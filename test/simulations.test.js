import { describe, it, expect } from "vitest";
import { dupliquerSimulation, enregistrerSimulation, etatSimulations, lienSimulation, listerSimulations, nomPropose, ouvrirSimulation, renommerSimulation, restaurerSimulation, resumeSimulation, supprimerSimulation } from "../src/lib/simulations";
import { adopterPartage, effacerSaisies, estPartagee, lienPartage, partageModifie, reprendrePartage } from "../src/lib/storage";

// localStorage en mémoire
function memoire(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    get length() { return m.size; },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  };
}
const noms = (mode, base) => listerSimulations(mode, base).map(s => s.nom);

describe("simulations enregistrées", () => {
  it("enregistre la saisie en cours, puis la remet à la place d'une autre", () => {
    const base = memoire({ "income-simulator:tjm": "500", "income-simulator:cdiBrut": "45000" });
    expect(enregistrerSimulation("simulateur", " À 500 ", base)).toBe(true);
    base.setItem("income-simulator:tjm", "650");
    base.setItem("income-simulator:loyer", "300");
    expect(ouvrirSimulation("simulateur", "À 500", base)).toBe(true);
    expect(base.getItem("income-simulator:tjm")).toBe("500");
    expect(base.getItem("income-simulator:loyer")).toBeNull();
    expect(base.getItem("income-simulator:cdiBrut")).toBe("45000"); // l'autre page n'est pas touchée
  });

  it("tient une liste par page", () => {
    const base = memoire({ "income-simulator:cdiBrut": "45000", "income-simulator:cdi.parts": "2" });
    enregistrerSimulation("salaire", "Poste actuel", base);
    expect(noms("simulateur", base)).toEqual([]);
    base.setItem("income-simulator:cdiBrut", "60000");
    ouvrirSimulation("salaire", "Poste actuel", base);
    expect(base.getItem("income-simulator:cdiBrut")).toBe("45000");
    expect(base.getItem("income-simulator:cdi.parts")).toBe("2");
  });

  it("remplace un nom déjà pris, renomme sans écraser une autre, et supprime", () => {
    const base = memoire({ "income-simulator:tjm": "500" });
    enregistrerSimulation("simulateur", "A", base);
    enregistrerSimulation("simulateur", "B", base);
    base.setItem("income-simulator:tjm", "700");
    enregistrerSimulation("simulateur", "A", base);
    expect(noms("simulateur", base)).toEqual(["A", "B"]);
    expect(listerSimulations("simulateur", base)[0].saisies).toEqual([["tjm", "700"]]);
    expect(renommerSimulation("simulateur", "A", "B", base)).toBe(false);
    expect(renommerSimulation("simulateur", "A", "  ", base)).toBe(false);
    expect(renommerSimulation("simulateur", "A", "C", base)).toBe(true);
    supprimerSimulation("simulateur", "B", base);
    expect(noms("simulateur", base)).toEqual(["C"]);
  });

  it("reste hors de la réinitialisation et du lien de partage", () => {
    const base = memoire({ "income-simulator:tjm": "500" });
    enregistrerSimulation("simulateur", "Secret", base);
    expect(lienPartage("simulateur", "https://exemple.test/", base)).not.toContain("Secret");
    effacerSaisies("simulateur", base);
    expect(noms("simulateur", base)).toEqual(["Secret"]);
  });

  it("repère la simulation affichée, et la saisie qui serait perdue", () => {
    const base = memoire({ "income-simulator:tjm": "500" });
    enregistrerSimulation("simulateur", "A", base);
    // Une valeur égale à celle par défaut ne change rien à ce qui est affiché
    base.setItem("income-simulator:loyer", "700");
    expect(etatSimulations("simulateur", base)).toMatchObject({ affichees: new Set(["A"]), nonEnregistree: false });
    base.setItem("income-simulator:loyer", "300");
    expect(etatSimulations("simulateur", base)).toMatchObject({ affichees: new Set(), nonEnregistree: true });
    effacerSaisies("simulateur", base);
    expect(etatSimulations("simulateur", base).nonEnregistree).toBe(false);
  });

  it("ignore une liste illisible et signale un stockage qui refuse d'écrire", () => {
    expect(noms("simulateur", memoire({ "tedori:simulations:simulateur": "{oups" }))).toEqual([]);
    expect(noms("simulateur", memoire({ "tedori:simulations:simulateur": '[null,{"nom":1},{"nom":"ok","saisies":[]}]' }))).toEqual(["ok"]);
    const plein = { ...memoire(), setItem: () => { throw new Error("quota"); } };
    expect(enregistrerSimulation("simulateur", "A", plein)).toBe(false);
  });

  it("retient la simulation d'où part la saisie, et la voit modifiée quand la saisie change", () => {
    const base = memoire({ "income-simulator:tjm": "500" });
    enregistrerSimulation("simulateur", "A", base);
    expect(etatSimulations("simulateur", base)).toMatchObject({ courante: "A", modifiee: false });
    base.setItem("income-simulator:tjm", "650");
    expect(etatSimulations("simulateur", base)).toMatchObject({ courante: "A", modifiee: true, nonEnregistree: true });
    enregistrerSimulation("simulateur", "A", base); // « Mettre à jour »
    expect(etatSimulations("simulateur", base)).toMatchObject({ courante: "A", modifiee: false });
    enregistrerSimulation("simulateur", "B", base);
    ouvrirSimulation("simulateur", "A", base);
    expect(etatSimulations("simulateur", base).courante).toBe("A");
    renommerSimulation("simulateur", "A", "A bis", base);
    expect(etatSimulations("simulateur", base).courante).toBe("A bis");
    supprimerSimulation("simulateur", "A bis", base);
    expect(etatSimulations("simulateur", base).courante).toBeNull();
  });

  it("traite deux noms qui ne diffèrent que par la casse comme le même", () => {
    const base = memoire({ "income-simulator:tjm": "500" });
    enregistrerSimulation("simulateur", "Essai", base);
    enregistrerSimulation("simulateur", "essai", base);
    expect(noms("simulateur", base)).toEqual(["essai"]);
    enregistrerSimulation("simulateur", "Autre", base);
    expect(renommerSimulation("simulateur", "Autre", "ESSAI", base)).toBe(false);
    expect(renommerSimulation("simulateur", "essai", "Essai", base)).toBe(true);
  });

  it("annule une suppression à la même place, et duplique juste après l'original", () => {
    const base = memoire({ "income-simulator:tjm": "500" });
    ["A", "B", "C"].forEach(n => enregistrerSimulation("simulateur", n, base));
    const retire = supprimerSimulation("simulateur", "B", base);
    expect(retire?.place).toBe(1);
    expect(restaurerSimulation("simulateur", retire.simulation, retire.place, base)).toBe(true);
    expect(noms("simulateur", base)).toEqual(["A", "B", "C"]);
    expect(supprimerSimulation("simulateur", "Z", base)).toBeNull();
    expect(dupliquerSimulation("simulateur", "A", base)).toBe("A (copie)");
    expect(dupliquerSimulation("simulateur", "A", base)).toBe("A (copie) (2)");
    expect(noms("simulateur", base)).toEqual(["A", "A (copie) (2)", "A (copie)", "B", "C"]);
  });

  it("propose un nom et un résumé tirés de la saisie", () => {
    expect(nomPropose("simulateur", [], [["jours", "180"], ["tjm", "700"]])).toBe("TJM 700 € · 180 j");
    expect(nomPropose("simulateur", [{ nom: "tjm 700 € · 180 j", saisies: [] }], [["jours", "180"], ["tjm", "700"]])).toBe("TJM 700 € · 180 j (2)");
    expect(nomPropose("simulateur", [{ nom: "X", saisies: [] }], [])).toBe("Simulation 2");
    expect(nomPropose("salaire", [], [["cdiBrut", "45000"]])).toMatch(/^Salaire 45\s000 €$/);
    expect(resumeSimulation("simulateur", [["jours", "218"], ["tjm", "540"]])).toBe("540 € × 218 j");
    expect(resumeSimulation("simulateur", [])).toBe("Valeurs de départ");
  });

  it("donne le lien d'une simulation enregistrée, comme une sauvegarde", () => {
    const base = memoire({ "income-simulator:tjm": "500" });
    enregistrerSimulation("simulateur", "A", base);
    base.setItem("income-simulator:tjm", "900");
    const lien = lienSimulation("simulateur", "A", "https://exemple.test/", base);
    expect(lien).toContain("partage=simulateur");
    expect(lien).toContain("tjm=500");
    expect(lienSimulation("simulateur", "Z", "https://exemple.test/", base)).toBeNull();
  });
});

describe("lien partagé ouvert à part", () => {
  it("sait si le visiteur l'a modifié, et peut le garder à la place de sa saisie", () => {
    const local = memoire({ "income-simulator:tjm": "400" });
    const session = memoire();
    reprendrePartage("simulateur", "#partage=simulateur&tjm=800", local, session);
    expect(estPartagee("simulateur", session)).toBe(true);
    expect(partageModifie("simulateur", local, session)).toBe(false);
    session.setItem("income-simulator:tjm", "820");
    expect(partageModifie("simulateur", local, session)).toBe(true);
    expect(local.getItem("income-simulator:tjm")).toBe("400"); // la saisie du visiteur n'a pas bougé
    adopterPartage("simulateur", local, session);
    expect(estPartagee("simulateur", session)).toBe(false);
    expect(local.getItem("income-simulator:tjm")).toBe("820");
    expect(partageModifie("simulateur", local, session)).toBe(false);
  });
});
