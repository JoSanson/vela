export const widgets = {
  reprise: `<legend>Par où commencer ?</legend>
 <label>Ce que vous avez sous la main
 <select name="source">
 <option value="mac">Arc fonctionne sur Mac</option><option value="windows">Arc fonctionne sur Windows</option>
 <option value="md">Un fichier Markdown</option>
 <option value="zip">Une archive ZIP d’Easels</option>
 <option value="old">L’ancien ordinateur seulement</option>
 </select></label><output aria-live="polite"></output><a href="#reprise">Voir les étapes ↓</a>`,
  temps: `<legend>Quand le temps investi sera-t-il récupéré ?</legend>
 <label>Préparation supplémentaire en minutes<input type="number" min="0" max="100000" value="60" name="setup"></label>
 <label>Secondes gagnées par opération<input type="number" min="0" max="86400" step="any" name="gain" value="15"></label>
 <label>Opérations par jour travaillé<input type="number" min="1" max="10000" value="8" name="frequency"></label>
 <output aria-live="polite"></output>`,
  archive: `<legend>Cet onglet sera-t-il archivé ?</legend>
 <label>Heures depuis la dernière utilisation<input type="number" min="0" max="100000" step="any" name="hours" value="65"></label>
 <label>Délai choisi<select name="limit"><option value="12">12 heures</option><option value="24" selected>24 heures</option><option value="168">7 jours</option><option value="720">30 jours</option></select></label>
 <label>État de l’onglet<select name="state"><option value="ordinary">Onglet du jour inactif</option><option>Actif dans son Space</option><option>Lecture audio en cours</option><option>Dans une vue partagée</option><option>Épingle ou favori</option></select></label>
 <output aria-live="polite"></output>`,
};
