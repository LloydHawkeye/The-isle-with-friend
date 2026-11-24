#!/usr/bin/env python3
"""Serveur du tracker avec rooms privées (bibliothèque standard uniquement, Python 3.9+).

Sert le dossier tracker/ et relaie les positions entre les membres d'une même room.
Une room est identifiée par un code aléatoire (~40 bits) : qui a le code peut la rejoindre.
Chaque membre partage sa position et son trajet récent (1 500 points au plus).
Tout reste en mémoire : arrêter le serveur efface les rooms.

Usage : python outils\\serveur-rooms.py [--port 8765] [--ouvert]
  --ouvert : écoute sur toutes les interfaces (réseau local). Par défaut : 127.0.0.1 seulement,
             ce qui convient à un tunnel (cloudflared, ngrok…) lancé sur la même machine.
"""
import argparse
import gzip
import json
import math
import re
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

PUBLIC = Path(__file__).resolve().parent.parent / 'tracker'
ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'   # sans 0/O/1/I/L, lisible à voix haute
LONGUEUR_CODE = 8
MAX_MEMBRES = 16
MAX_ROOMS = 200
MAX_CORPS = 2048
PURGE_MEMBRE = 600        # secondes sans connexion ni activité avant de retirer un membre
PURGE_ROOM = 12 * 3600    # secondes d'inactivité avant de supprimer une room
LIMITE_CREATION = (20, 3600)   # 20 rooms par heure et par adresse
LIMITE_ECHECS = (30, 60)       # 30 codes inconnus par minute et par adresse (anti-devinette)
MAX_COORD = 650000
MAX_TRACE = 1500          # points de trajet gardés par membre (un point tous les ~250 unités de déplacement)
PAS_TRACE = 250

TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
         '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml'}
# Fichiers texte envoyés compressés (gzip) quand le navigateur ou le tunnel l'accepte (Cloudflare le demande toujours) :
# ~1,1 Mo de scripts et de données ramenés à ~0,4 Mo par ami sur la connexion de l'hôte. Les images sont déjà compressées.
COMPRESSER = {'.html', '.js', '.css', '.json', '.svg'}
compresses = {}   # fichier -> (empreinte, octets gzip) : compressé une fois, tant que le fichier ne change pas

URL_PUBLIQUE = None   # adresse du tunnel (option --public-url), utilisée pour le lien d'invitation
verrou = threading.RLock()
rooms = {}     # code -> Room
limites = {}   # (genre, adresse) -> [horodatages]


class Room:
    def __init__(self, code):
        self.code = code
        self.membres = {}      # id -> dict(token, nom, couleur, pos, t_pos, vu, dernier)
        self.version = 0       # augmente à chaque changement ; les clients attendent qu'elle dépasse la leur
        self.cond = threading.Condition(verrou)
        self.actif = time.time()


def valide_nom(v):
    if not isinstance(v, str):
        return None
    v = ''.join(c for c in v if c.isprintable()).strip()[:24]
    return v or None


def valide_couleur(v):
    return v if isinstance(v, str) and re.fullmatch(r'#[0-9a-fA-F]{6}', v) else None


def valide_hex(v, mini, maxi):
    return v if isinstance(v, str) and re.fullmatch(r'[0-9a-f]{%d,%d}' % (mini, maxi), v) else None


def nombre(v, borne):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or abs(v) > borne:
        return None
    return float(v)


def normaliser_code(c):
    c = re.sub(r'[\s-]', '', str(c or '')).upper()
    return c if re.fullmatch('[%s]{%d}' % (ALPHABET, LONGUEUR_CODE), c) else None


def depasse(genre, adresse, regle):
    """Compte un événement et dit si la limite (nombre, fenêtre en secondes) est dépassée."""
    nb, fenetre = regle
    maintenant = time.time()
    with verrou:
        liste = [t for t in limites.get((genre, adresse), []) if maintenant - t < fenetre]
        liste.append(maintenant)
        limites[(genre, adresse)] = liste
        return len(liste) > nb


def public(id_, m):
    p = m['pos']
    return {'id': id_, 'nom': m['nom'], 'couleur': m['couleur'],
            'lat': p['lat'] if p else None, 'long': p['long'] if p else None, 'alt': p['alt'] if p else None,
            'manuel': bool(p and p['manuel']), 'age': int((time.time() - m['t_pos']) * 1000) if p else None,
            'n': m['trace_debut'] + len(m['trace']), 'g': m['trace_gen'],   # taille et « génération » du trajet : les clients ne téléchargent que le nouveau
            'ret': m['retires']}   # derniers points retirés à la main (par lui ou un ami) : son navigateur les retire aussi de son trajet


def vider_trace(m):
    m['trace_debut'] += len(m['trace'])
    m['trace'] = []
    m['trace_gen'] += 1
    m['retires'] = []


def diffuser(room, *_):
    """Signale un changement : les clients en attente reçoivent aussitôt le nouvel état."""
    room.version += 1
    room.cond.notify_all()


def etat(room):
    return {'version': room.version, 'membres': [public(i, m) for i, m in room.membres.items()]}


def nettoyer():
    while True:
        time.sleep(30)
        maintenant = time.time()
        with verrou:
            for code, room in list(rooms.items()):
                for id_, m in list(room.membres.items()):
                    if maintenant - m['vu'] > PURGE_MEMBRE:
                        del room.membres[id_]
                        diffuser(room, 'depart', {'id': id_})
                if maintenant - room.actif > PURGE_ROOM:
                    del rooms[code]
            for cle in [k for k, v in limites.items() if not v or maintenant - v[-1] > 3600]:
                del limites[cle]


class Gestionnaire(BaseHTTPRequestHandler):
    server_version = 'IsleRooms'

    def log_message(self, *args):   # pas de journal : les codes de room passent dans les chemins
        pass

    # ---------- utilitaires ----------
    def adresse(self):
        a = self.client_address[0]
        if a in ('127.0.0.1', '::1'):   # derrière un tunnel local : l'adresse réelle est dans l'en-tête du tunnel
            a = (self.headers.get('CF-Connecting-IP') or self.headers.get('X-Forwarded-For') or a).split(',')[0].strip()
        return a

    def repondre(self, statut, corps=None, type_='application/json', cache='no-store', etag=None, entetes=None):
        octets = b'' if corps is None else (corps if isinstance(corps, bytes) else json.dumps(corps).encode())
        self.send_response(statut)
        self.send_header('Content-Type', type_)
        self.send_header('Content-Length', str(len(octets)))
        self.send_header('Cache-Control', cache)
        if etag:
            self.send_header('ETag', etag)
        for nom, valeur in (entetes or {}).items():
            self.send_header(nom, valeur)
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(octets)

    def erreur(self, statut, message):
        self.repondre(statut, {'erreur': message})

    def lire_json(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            n = -1
        if n < 0 or n > MAX_CORPS:
            self.erreur(413, 'Requête trop grande.')
            return None
        try:
            d = json.loads(self.rfile.read(n) or b'{}')
        except ValueError:
            self.erreur(400, 'JSON invalide.')
            return None
        if not isinstance(d, dict):
            self.erreur(400, 'Objet JSON attendu.')
            return None
        return d

    def trouver_room(self, code):
        """Room existante ou None. Les codes inconnus comptent contre la limite anti-devinette."""
        with verrou:
            room = rooms.get(code)
        if room is None and depasse('echec', self.adresse(), LIMITE_ECHECS):
            self.erreur(429, 'Trop d’essais, patiente une minute.')
            return False
        if room is None:
            self.erreur(404, 'Room introuvable.')
            return False
        return room

    # ---------- routes ----------
    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        chemin = urlsplit(self.path)
        m = re.fullmatch(r'/api/rooms/([^/]+)/(etat|trace)', chemin.path)
        if m:
            return (self.attendre_etat if m.group(2) == 'etat' else self.lire_trace)(m.group(1), parse_qs(chemin.query))
        if chemin.path == '/api/config':
            return self.repondre(200, {'urlPublique': URL_PUBLIQUE})
        if chemin.path.startswith('/api/'):
            return self.erreur(404, 'Inconnu.')
        self.statique(chemin.path)

    def do_POST(self):
        chemin = urlsplit(self.path).path
        if chemin == '/api/rooms':
            return self.creer()
        m = re.fullmatch(r'/api/rooms/([^/]+)/(membre|pos|quitter)', chemin)
        if not m:
            return self.erreur(404, 'Inconnu.')
        code = normaliser_code(m.group(1))
        if not code:
            return self.erreur(404, 'Room introuvable.')
        d = self.lire_json()
        if d is None:
            return
        room = self.trouver_room(code)
        if room is False:
            return
        getattr(self, 'action_' + m.group(2))(room, d)

    def statique(self, chemin):
        rel = unquote(chemin)
        if rel in ('', '/'):
            self.send_response(302)
            self.send_header('Location', '/tracker/' + ('?' + urlsplit(self.path).query if urlsplit(self.path).query else ''))
            self.end_headers()
            return
        if not rel.startswith('/tracker/'):
            return self.repondre(404)
        rel = rel[len('/tracker/'):] or 'index.html'
        if rel.endswith('/'):
            rel += 'index.html'
        fichier = (PUBLIC / rel).resolve()
        if PUBLIC.resolve() not in fichier.parents or not fichier.is_file():
            return self.repondre(404)
        # Cache « à revalider » : le navigateur garde le fichier et redemande seulement s'il a changé (réponse 304 vide).
        # La carte fait ~7 Mo : sans ça, chaque ouverture de page la renvoyait à chaque ami par la connexion de l'hôte.
        # Un fichier modifié change d'empreinte, donc une mise à jour est toujours vue après relance.
        st = fichier.stat()
        empreinte = f'"{st.st_mtime_ns:x}-{st.st_size:x}"'
        texte = fichier.suffix.lower() in COMPRESSER
        gz = texte and 'gzip' in (self.headers.get('Accept-Encoding') or '').lower()
        if gz:
            empreinte = empreinte[:-1] + '-gz"'   # version compressée : son empreinte à elle
        entetes = {'Vary': 'Accept-Encoding'} if texte else {}
        if empreinte in (self.headers.get('If-None-Match') or ''):
            self.send_response(304)
            self.send_header('ETag', empreinte)
            self.send_header('Cache-Control', 'no-cache')
            for nom, valeur in entetes.items():
                self.send_header(nom, valeur)
            self.end_headers()
            return
        if gz:
            deja = compresses.get(fichier)
            if not deja or deja[0] != empreinte:
                deja = compresses[fichier] = (empreinte, gzip.compress(fichier.read_bytes(), compresslevel=6))
            corps = deja[1]
            entetes['Content-Encoding'] = 'gzip'
        else:
            corps = fichier.read_bytes()
        self.repondre(200, corps, TYPES.get(fichier.suffix.lower(), 'application/octet-stream'),
                      cache='no-cache', etag=empreinte, entetes=entetes)

    def creer(self):
        if self.lire_json() is None:
            return
        if depasse('creation', self.adresse(), LIMITE_CREATION):
            return self.erreur(429, 'Trop de rooms créées, réessaie plus tard.')
        with verrou:
            if len(rooms) >= MAX_ROOMS:
                return self.erreur(503, 'Serveur plein.')
            code = ''.join(secrets.choice(ALPHABET) for _ in range(LONGUEUR_CODE))
            rooms[code] = Room(code)
        self.repondre(201, {'code': code})

    def action_membre(self, room, d):
        """Entrer dans la room, ou mettre à jour son pseudo / sa couleur."""
        id_, token = valide_hex(d.get('id'), 8, 32), valide_hex(d.get('token'), 32, 64)
        nom, couleur = valide_nom(d.get('nom')), valide_couleur(d.get('couleur'))
        if not (id_ and token and nom and couleur):
            return self.erreur(400, 'Pseudo, couleur ou identifiant invalide.')
        with verrou:
            m = room.membres.get(id_)
            if m and not secrets.compare_digest(m['token'], token):
                return self.erreur(403, 'Identifiant déjà pris.')
            if not m:
                if len(room.membres) >= MAX_MEMBRES:
                    return self.erreur(409, 'Room pleine.')
                m = room.membres[id_] = {'token': token, 'pos': None, 't_pos': 0, 'dernier': 0, 'trace': [], 'trace_debut': 0, 'trace_gen': 0, 'retires': []}
            m.update(nom=nom, couleur=couleur, vu=time.time())
            room.actif = time.time()
            diffuser(room, 'maj', public(id_, m))
        self.repondre(200, {'ok': True})

    def action_pos(self, room, d):
        id_, token = valide_hex(d.get('id'), 8, 32), valide_hex(d.get('token'), 32, 64)
        efface = d.get('efface') is True   # arrêt du partage : position et trajet disparaissent chez les autres
        nouvelle_trace = d.get('nouvelle_trace') is True   # nouvelle vie : on repart d'un trajet vide
        # Identifiant de la vie en cours (« Nettoyer map » en crée une nouvelle), joint à chaque position : s'il change,
        # le trajet est vidé même si le message nouvelle_trace s'est perdu (raté du tunnel, nettoyage hors de la room).
        vie = nombre(d.get('vie'), 1e15)
        retirer = d.get('retirer') is True   # point mal lu supprimé à la main : on le retire du trajet (lat/long = le point)
        lat, long_ = nombre(d.get('lat'), MAX_COORD), nombre(d.get('long'), MAX_COORD)
        alt = nombre(d.get('alt'), 1e7) if d.get('alt') is not None else None
        age = nombre(d.get('age'), 3600000) or 0
        if not id_ or not token or (not efface and not nouvelle_trace and (lat is None or long_ is None)):
            return self.erreur(400, 'Position invalide.')
        with verrou:
            m = room.membres.get(id_)
            if not m or not secrets.compare_digest(m['token'], token):
                return self.erreur(403, 'Membre inconnu : rejoins la room.')
            maintenant = time.time()
            m['vu'] = room.actif = maintenant
            if retirer:
                # Mon trajet, ou celui d'un ami de la room (`membre`) : tout membre peut retirer un point mal lu.
                cible_id = valide_hex(d.get('membre'), 8, 32) or id_
                cible = room.membres.get(cible_id)
                if not cible:
                    return self.repondre(204)
                garde = [p for p in cible['trace'] if math.hypot(p[0] - lat, p[1] - long_) > 5]
                if len(garde) != len(cible['trace']):
                    cible['trace_debut'] += len(cible['trace'])   # nouvelle « génération » : les clients retéléchargent le trajet entier
                    cible['trace'] = garde
                    cible['trace_gen'] += 1
                # Point mal lu = sa position actuelle : on la ramène au dernier point restant du trajet (sinon le trait
                # vers le point lointain reste affiché chez tout le monde, la position finissant le trajet).
                p = cible['pos']
                if p and math.hypot(p['lat'] - lat, p['long'] - long_) <= 5:
                    t = cible['trace']
                    cible['pos'] = {'lat': t[-1][0], 'long': t[-1][1], 'alt': p['alt'], 'manuel': p['manuel']} if t else None
                # Le propriétaire du trajet le retire aussi de sa propre carte (même si le serveur ne l'avait pas, envois espacés).
                cible['retires'] = (cible['retires'] + [[round(lat), round(long_)]])[-20:]
                diffuser(room, 'maj', public(cible_id, cible))
                return self.repondre(204)
            if efface or nouvelle_trace:
                if efface:
                    m['pos'] = None
                if nouvelle_trace and vie is not None:
                    m['vie'] = vie
                vider_trace(m)
                diffuser(room, 'maj', public(id_, m))
                return self.repondre(204)
            if maintenant - m['dernier'] < 0.25:   # trop rapproché : ignoré sans erreur
                return self.repondre(204)
            m['dernier'] = maintenant
            if vie is not None:
                if m.get('vie') is not None and m['vie'] != vie:
                    vider_trace(m)
                m['vie'] = vie
            m['pos'] = {'lat': lat, 'long': long_, 'alt': alt, 'manuel': bool(d.get('manuel'))}
            m['t_pos'] = maintenant - max(0, age) / 1000
            t = m['trace']
            if not t or math.hypot(lat - t[-1][0], long_ - t[-1][1]) > PAS_TRACE:
                t.append([round(lat), round(long_)])
                if len(t) > MAX_TRACE:
                    del t[:100]
                    m['trace_debut'] += 100
            diffuser(room, 'maj', public(id_, m))
        self.repondre(204)

    def action_quitter(self, room, d):
        id_, token = valide_hex(d.get('id'), 8, 32), valide_hex(d.get('token'), 32, 64)
        with verrou:
            m = room.membres.get(id_) if id_ else None
            if not m or not token or not secrets.compare_digest(m['token'], token):
                return self.erreur(403, 'Membre inconnu.')
            del room.membres[id_]
            diffuser(room, 'depart', {'id': id_})
        self.repondre(204)

    def lire_trace(self, brut, requete):
        """Points de trajet d'un membre à partir de l'indice `apres` (téléchargement incrémental)."""
        code = normaliser_code(brut)
        if not code:
            return self.erreur(404, 'Room introuvable.')
        room = self.trouver_room(code)
        if room is False:
            return
        id_ = valide_hex((requete.get('membre') or [''])[0], 8, 32)
        try:
            apres = int((requete.get('apres') or ['0'])[0])
        except ValueError:
            apres = 0
        with verrou:
            m = room.membres.get(id_) if id_ else None
            if not m:
                return self.erreur(404, 'Membre inconnu.')
            debut = min(max(apres, m['trace_debut']), m['trace_debut'] + len(m['trace']))
            corps = {'debut': debut, 'points': m['trace'][debut - m['trace_debut']:], 'g': m['trace_gen']}
        self.repondre(200, corps)

    def attendre_etat(self, brut, requete):
        """Longue interrogation : répond tout de suite si la room a changé depuis `depuis`,
        sinon attend jusqu'à 20 s un changement. Fonctionne derrière n'importe quel tunnel (pas de flux continu)."""
        code = normaliser_code(brut)
        if not code:
            return self.erreur(404, 'Room introuvable.')
        room = self.trouver_room(code)
        if room is False:
            return
        try:
            depuis = int((requete.get('depuis') or ['-1'])[0])
        except ValueError:
            depuis = -1
        id_ = valide_hex((requete.get('id') or [''])[0], 8, 32)
        with verrou:
            fin = time.time() + 20
            room.actif = time.time()
            if id_ in room.membres:
                room.membres[id_]['vu'] = time.time()
            while room.version <= depuis and time.time() < fin:
                room.cond.wait(fin - time.time())
            corps = etat(room)
        self.repondre(200, corps)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--port', type=int, default=8765)
    p.add_argument('--ouvert', action='store_true', help='écouter sur toutes les interfaces (réseau local)')
    p.add_argument('--public-url', help="adresse publique du tunnel : le lien d'invitation l'utilise, même si le tracker est ouvert en localhost")
    a = p.parse_args()
    global URL_PUBLIQUE
    URL_PUBLIQUE = a.public_url.rstrip('/') if a.public_url and re.fullmatch(r'https?://[A-Za-z0-9.:-]+/?', a.public_url) else None
    ThreadingHTTPServer.daemon_threads = True
    serveur = ThreadingHTTPServer(('0.0.0.0' if a.ouvert else '127.0.0.1', a.port), Gestionnaire)
    threading.Thread(target=nettoyer, daemon=True).start()
    print('Serveur pret : http://localhost:%d/tracker/' % a.port)
    if not a.ouvert:
        print('Pour tes amis : expose ce port avec un tunnel (voir tracker/ROOMS.md) ou relance avec --ouvert pour le reseau local.')
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
