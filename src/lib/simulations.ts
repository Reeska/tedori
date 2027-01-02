import { empreinte, lienSaisies, navigateur, remplacerSaisies, saisiesEnCours } from "./storage";
import type { Mode, Saisies } from "./storage";

// Simulations enregistrées sous un nom, dans le navigateur seulement : une liste par mode.
// Leurs clés sont hors du préfixe des saisies, pour que « Réinitialiser » et le partage ne les touchent pas.
const CLE = "tedori:simulations:";
// Nom de la dernière simulation ouverte ou enregistrée : la saisie en part, et « Mettre à jour » y revient
const COURANTE = "tedori:simulations-courante:";
export const LONGUEUR_NOM = 60;

export type Simulation = { nom: string; saisies: Saisies };
type Base = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

const estSimulation = (s: unknown): s is Simulation => {
  const { nom, saisies } = (s ?? {}) as Partial<Simulation>;
  return typeof nom === "string" && Array.isArray(saisies)
    && saisies.every(c => Array.isArray(c) && typeof c[0] === "string" && typeof c[1] === "string");
};

// Deux noms qui ne diffèrent que par la casse ou les espaces autour désignent la même simulation
const cle = (nom: string) => nom.trim().toLocaleLowerCase("fr");
export const memeNom = (a: string, b: string): boolean => cle(a) === cle(b);
export const trouver = (liste: Simulation[], nom: string): Simulation | undefined => liste.find(s => memeNom(s.nom, nom));

export function listerSimulations(mode: Mode, base: Base | null = navigateur()): Simulation[] {
  try {
    const lu: unknown = JSON.parse(base?.getItem(CLE + mode) ?? "[]");
    return Array.isArray(lu) ? lu.filter(estSimulation) : [];
  } catch { return []; }
}

// Renvoie false si le navigateur refuse d'écrire (stockage bloqué ou plein)
function ecrireListe(mode: Mode, liste: Simulation[], base: Base | null): boolean {
  if (!base) return false;
  try { base.setItem(CLE + mode, JSON.stringify(liste)); return true; }
  catch { return false; }
}

function retenir(mode: Mode, nom: string | null, base: Base | null): void {
  try { if (nom) base?.setItem(COURANTE + mode, nom); else base?.removeItem(COURANTE + mode); }
  catch { /* sans elle, la saisie apparaît simplement comme non enregistrée */ }
}

// Enregistre des saisies (par défaut la saisie en cours) ; un nom déjà pris est remplacé, à sa place dans la liste
export function enregistrerSimulation(mode: Mode, nom: string, base: Base | null = navigateur(), saisies?: Saisies): boolean {
  if (!base || !nom.trim()) return false;
  const nouvelle = { nom: nom.trim(), saisies: saisies ?? saisiesEnCours(mode, base) };
  const liste = listerSimulations(mode, base);
  const suite = trouver(liste, nouvelle.nom)
    ? liste.map(s => (memeNom(s.nom, nouvelle.nom) ? nouvelle : s))
    : [...liste, nouvelle];
  if (!ecrireListe(mode, suite, base)) return false;
  if (!saisies) retenir(mode, nouvelle.nom, base);
  return true;
}

// Renvoie false si le nouveau nom est vide ou déjà porté par une autre simulation
export function renommerSimulation(mode: Mode, ancien: string, nom: string, base: Base | null = navigateur()): boolean {
  const nouveau = nom.trim();
  const liste = listerSimulations(mode, base);
  if (!nouveau || (!memeNom(nouveau, ancien) && trouver(liste, nouveau))) return false;
  if (!ecrireListe(mode, liste.map(s => (s.nom === ancien ? { ...s, nom: nouveau } : s)), base)) return false;
  if (base?.getItem(COURANTE + mode) === ancien) retenir(mode, nouveau, base);
  return true;
}

// Renvoie la simulation retirée et sa place, pour pouvoir l'annuler ; null si rien n'a été supprimé
export function supprimerSimulation(mode: Mode, nom: string, base: Base | null = navigateur()): { simulation: Simulation; place: number } | null {
  const liste = listerSimulations(mode, base);
  const place = liste.findIndex(s => s.nom === nom);
  if (place < 0 || !ecrireListe(mode, liste.filter((_, i) => i !== place), base)) return null;
  return { simulation: liste[place], place };
}

// Remet une simulation supprimée à sa place ; sans effet si son nom a été repris entre-temps
export function restaurerSimulation(mode: Mode, simulation: Simulation, place: number, base: Base | null = navigateur()): boolean {
  const liste = listerSimulations(mode, base);
  if (trouver(liste, simulation.nom)) return false;
  return ecrireListe(mode, [...liste.slice(0, place), simulation, ...liste.slice(place)], base);
}

// Premier nom libre de la forme « base », « base (2) », « base (3) »…
export function nomLibre(liste: Simulation[], racine: string): string {
  if (!trouver(liste, racine)) return racine;
  let n = 2;
  while (trouver(liste, `${racine} (${n})`)) n++;
  return `${racine} (${n})`;
}

// Copie d'une simulation, rangée juste après elle
export function dupliquerSimulation(mode: Mode, nom: string, base: Base | null = navigateur()): string | null {
  const liste = listerSimulations(mode, base);
  const place = liste.findIndex(s => s.nom === nom);
  if (place < 0) return null;
  const copie = { nom: nomLibre(liste, `${nom} (copie)`.slice(0, LONGUEUR_NOM)), saisies: liste[place].saisies };
  return ecrireListe(mode, [...liste.slice(0, place + 1), copie, ...liste.slice(place + 1)], base) ? copie.nom : null;
}

const euros = (v: string) => `${Math.round(Number(v)).toLocaleString("fr-FR")} €`;
const valeur = (saisies: Saisies, nom: string) => saisies.find(([n]) => n === nom)?.[1];

// Une ligne qui dit de quoi parle une simulation : ce qui la distingue d'une autre au premier coup d'œil
export function resumeSimulation(mode: Mode, saisies: Saisies): string {
  if (mode === "salaire") {
    const brut = valeur(saisies, "cdiBrut");
    return brut ? `${euros(brut)} brut / an` : "Salaire non saisi";
  }
  const tjm = valeur(saisies, "tjm"), jours = valeur(saisies, "jours"), ca = valeur(saisies, "ca");
  if (tjm && jours) return `${euros(tjm)} × ${jours} j`;
  if (tjm) return `TJM ${euros(tjm)}`;
  if (ca) return `CA ${euros(ca)} / an`;
  return "Valeurs de départ";
}

// Nom proposé pour enregistrer la saisie en cours : tiré de ce qui a été saisi, sinon « Simulation n »
export function nomPropose(mode: Mode, liste: Simulation[], saisies: Saisies): string {
  const tjm = valeur(saisies, "tjm"), jours = valeur(saisies, "jours"), brut = valeur(saisies, "cdiBrut");
  const racine = mode === "salaire"
    ? (brut ? `Salaire ${euros(brut)}` : "")
    : (tjm ? `TJM ${euros(tjm)}${jours ? ` · ${jours} j` : ""}` : "");
  if (racine) return nomLibre(liste, racine);
  let numero = liste.length + 1;
  while (trouver(liste, `Simulation ${numero}`)) numero++;
  return `Simulation ${numero}`;
}

// La liste, avec celle que la page affiche, celle dont la saisie part, et si la saisie en cours serait perdue
export function etatSimulations(mode: Mode, base: Base | null = navigateur()) {
  const liste = listerSimulations(mode, base);
  const saisies = base ? saisiesEnCours(mode, base) : [];
  const affichee = liste.length ? empreinte(mode, saisies) : "";
  const noms = liste.filter(s => empreinte(mode, s.saisies) === affichee).map(s => s.nom);
  let retenue: string | null = null;
  try { retenue = base?.getItem(COURANTE + mode) ?? null; } catch { /* stockage bloqué */ }
  const courante = retenue && liste.some(s => s.nom === retenue) ? retenue : null;
  return {
    liste,
    saisies,
    affichees: new Set(noms),
    courante,
    modifiee: courante !== null && !noms.includes(courante),
    nonEnregistree: saisies.length > 0 && noms.length === 0,
  };
}

// Met les saisies d'une simulation à la place de la saisie en cours ; la page doit ensuite être rechargée
export function ouvrirSimulation(mode: Mode, nom: string, base: Base | null = navigateur()): boolean {
  const simulation = listerSimulations(mode, base).find(s => s.nom === nom);
  if (!base || !simulation) return false;
  try { remplacerSaisies(mode, simulation.saisies, base); retenir(mode, simulation.nom, base); return true; }
  catch { return false; }
}

// Le lien de partage d'une simulation enregistrée : une copie de sauvegarde hors du navigateur
export function lienSimulation(mode: Mode, nom: string, adresse: string, base: Base | null = navigateur()): string | null {
  const simulation = listerSimulations(mode, base).find(s => s.nom === nom);
  return simulation ? lienSaisies(mode, adresse, simulation.saisies) : null;
}
