"""Lit uniquement l'en-tête des fichiers .utoc (lecture seule) et indique s'ils sont chiffrés.

Usage : python outils/entete_utoc.py "<dossier Paks>" "<fichier de sortie>"
"""
import struct
import sys
from pathlib import Path

DRAPEAUX = {1: "Compresse", 2: "Chiffre", 4: "Signe", 8: "Indexe"}


def lire_entete(chemin: Path) -> str:
    with chemin.open("rb") as f:
        donnees = f.read(81)
    if len(donnees) < 81 or donnees[:16] != b"-==--==--==--==-":
        return f"{chemin.name} : en-tete non reconnu"
    version = donnees[16]
    nb_entrees = struct.unpack_from("<I", donnees, 24)[0]
    guid_cle = donnees[64:80].hex()
    flags = donnees[80]
    noms = [nom for bit, nom in DRAPEAUX.items() if flags & bit] or ["aucun"]
    return (f"{chemin.name} : version={version} entrees={nb_entrees} "
            f"drapeaux={'+'.join(noms)} guid_cle={guid_cle}")


def main() -> None:
    dossier, sortie = Path(sys.argv[1]), Path(sys.argv[2])
    lignes = [lire_entete(p) for p in sorted(dossier.glob("*.utoc"))]
    sortie.parent.mkdir(parents=True, exist_ok=True)
    sortie.write_text("\n".join(lignes) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
