// Test bout en bout : vraie app (build servi par vite preview), vraie photo, API Gemini simulée.
// Usage : node tests/e2e/run.mjs   (nécessite `npm run build` et Chrome)
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, unlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const PHOTO = path.resolve("tests/Chapter 8 Premixed Lamina._page-0001.jpg");
const OUT = path.resolve("tests/e2e/out");
mkdirSync(OUT, { recursive: true });
const PORT = 4173;

const FAKE_MD = `# Chapter 8: Premixed Laminar Flames

Soit $E = mc^2$ et le flux :

$$\\frac{\\partial T}{\\partial t} = \\alpha \\nabla^2 T$$

\`\`\`mermaid
graph LR
  A[Preheat zone] --> B[Reaction zone] --> C[Post flame zone]
\`\`\`

\`\`\`svg
<svg viewBox="0 0 200 80" xmlns="http://www.w3.org/2000/svg" onload="window.__xss=1">
  <script>window.__xss=2</script>
  <rect x="10" y="10" width="180" height="60" fill="none" stroke="black"/>
  <line x1="100" y1="10" x2="100" y2="70" stroke="#d33"/>
  <text x="40" y="45">Unburned</text><text x="120" y="45">burned</text>
</svg>
\`\`\`

| A | B |
|---|---|
| 1 | 2 |

\`\`\`figure
box: 100 200 500 800
caption: Tube <img src=x onerror=alert(1)>
label: 150 500 250 700 | text | burned gas
label: 600 100 700 300 | math | T_{high}
\`\`\`

\`\`\`figure
caption: libellé pris à tort pour un schéma
label: 520 300 560 500 | text | flame front
\`\`\`

\`\`\`figure
box: 5 5 1 1
caption: Sans position valide
\`\`\`
`;
// Première réponse volontairement cassée (bloc sans structure) : l'application doit relancer toute seule la transcription.
const FAKE_BAD = FAKE_MD.replace(/```figure\nbox: 100 200[\s\S]*?```/, "```figure\nce bloc n'a aucune structure reconnaissable\n```");

// reconstruit avant de tester, pour ne jamais tester un build périmé
await new Promise((res, rej) => spawn(process.execPath, ["node_modules/vite/bin/vite.js", "build"], { stdio: "ignore" }).on("exit", c => (c === 0 ? res() : rej(new Error("build en échec")))));

const FAKE = process.env.NO_HOSTILE ? FAKE_MD.replace(' onload="window.__xss=1"', "") : FAKE_MD;

const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { stdio: "pipe" });
await new Promise((res, rej) => {
  server.stdout.on("data", d => String(d).includes(String(PORT)) && res());
  server.on("exit", c => rej(new Error("vite preview a quitté : " + c)));
  setTimeout(() => rej(new Error("vite preview trop long")), 20000);
});

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-web-security"] }); // CORS réel déjà validé à la main avec une vraie clé ; ici on teste le rendu avec une API simulée
const failures = [];
const check = (ok, label) => { console.log((ok ? "OK   " : "ECHEC") + " " + label); if (!ok) failures.push(label); };

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const problems = [];
  page.on("console", async m => {
    if (!["error", "warning"].includes(m.type())) return;
    const args = await Promise.all(m.args().map(a => a.evaluate(v => (v instanceof Error ? v.stack : String(v))).catch(() => "")));
    problems.push(args.join(" ") || m.text());
  });
  page.on("pageerror", e => problems.push("pageerror: " + e.message));

  // espion : note tout élément inséré dans la page avec un attribut on* (gestionnaire d'événement en ligne)
  await page.evaluateOnNewDocument(() => {
    window.__inlineHandlers = [];
    new MutationObserver(muts => muts.forEach(m => m.addedNodes.forEach(n => {
      if (n.nodeType !== 1) return;
      [n, ...n.querySelectorAll("*")].forEach(el => [...el.attributes].filter(a => /^on/i.test(a.name)).forEach(a => window.__inlineHandlers.push(`<${el.tagName.toLowerCase()} ${a.name}="${a.value.slice(0, 60)}">`)));
    }))).observe(document, { childList: true, subtree: true });
  });
  let apiHits = 0, lastBody = "";
  await page.setRequestInterception(true);
  page.on("request", req => {
    if (req.url().includes("generativelanguage.googleapis.com")) {
      apiHits++; lastBody = req.postData() || "";
      return req.respond({
        status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ candidates: [{ content: { parts: [{ text: apiHits === 1 ? FAKE_BAD : FAKE }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1234, candidatesTokenCount: 567 } }),
      });
    }
    req.continue();
  });

  // clé factice posée seulement si rien n'est enregistré (pour pouvoir tester la persistance après rechargement)
  await page.evaluateOnNewDocument(() => { if (!localStorage.getItem("kankre.settings")) localStorage.setItem("kankre.settings", JSON.stringify({ engine: "cloud", apiKey: "FAKE", model: "fake-model" })); });
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "networkidle0" });

  // 1. import de la vraie photo (17 Mo, 7314x10082)
  const t0 = Date.now();
  await (await page.$("#file")).uploadFile(PHOTO);
  await page.waitForSelector("#screen-crop:not([hidden])", { timeout: 60000 });
  console.log(`     photo chargée et affichée en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const dims = await page.evaluate(() => { const c = document.getElementById("crop-canvas"); return { w: c.width, h: c.height }; });
  check(dims.w > 100 && dims.h > 100, `écran de recadrage affiché (canvas ${dims.w}x${dims.h})`);
  await page.screenshot({ path: path.join(OUT, "1-crop.png") });

  // 2. glisser le coin haut-gauche vers l'intérieur, puis valider
  const box = await (await page.$("#crop-canvas")).boundingBox();
  const PAD = 22, iw = box.width - 2 * PAD, ih = box.height - 2 * PAD; // image affichée = canvas moins la marge
  const readCorners = () => page.$eval("#crop-canvas", c => JSON.parse(c.dataset.corners));
  const c0 = await readCorners();
  const workW = (c0[1].x - c0[0].x) / 0.94, scale = iw / workW; // pixels écran par pixel de travail
  // T2 : appui LOIN de tout coin (au tiers de l'image, côté haut-gauche) puis glissement de +60,+80 px écran
  const tap = { x: box.x + PAD + iw * 0.33, y: box.y + PAD + ih * 0.30 };
  await page.mouse.move(tap.x, tap.y);
  await page.mouse.down();
  await page.mouse.move(tap.x + 60, tap.y + 80, { steps: 6 });
  await page.mouse.up();
  const c1 = await readCorners();
  check(Math.abs((c1[0].x - c0[0].x) * scale - 60) < 2 && Math.abs((c1[0].y - c0[0].y) * scale - 80) < 2,
    `T2 : un appui loin des coins déplace le coin le plus proche du même déplacement (${((c1[0].x - c0[0].x) * scale).toFixed(1)}, ${((c1[0].y - c0[0].y) * scale).toFixed(1)} px écran)`);
  check([1, 2, 3].every(i => c1[i].x === c0[i].x && c1[i].y === c0[i].y), "T2 : les trois autres coins n'ont pas bougé");
  await page.screenshot({ path: path.join(OUT, "2-crop-dragged.png") });
  await page.click("#crop-ok");
  await page.waitForSelector("#screen-pages:not([hidden])", { timeout: 60000 });
  try {
    await page.waitForFunction(() => document.querySelector("#tab-note .katex") && document.querySelector('#tab-note .diagram[data-kind="mermaid"] svg'), { timeout: 20000 });
  } catch (e) {
    const dbg = await page.evaluate(() => ({ status: document.getElementById("result-msg").textContent, html: [...document.querySelectorAll("#tab-note .diagram")].map(d => d.outerHTML.slice(0, 700)) }));
    console.log("DIAGNOSTIC rendu :", dbg, "\nConsole :", problems);
    await page.screenshot({ path: path.join(OUT, "fail.png"), fullPage: true });
    throw e;
  }

  // 3. vérifications du rendu — on attend la fin réelle (« Terminé »), après l'éventuel nouvel essai automatique
  await page.waitForFunction(() => /^Terminé/.test(document.getElementById("result-msg").textContent), { timeout: 30000 });
  check(apiHits === 2, `schéma illisible au 1er essai -> un nouvel essai automatique, pas plus (${apiHits} appels)`);
  const sent = JSON.parse(lastBody).contents[0].parts[1].inline_data;
  check(sent.mime_type === "image/jpeg" && sent.data.length > 50_000, `image envoyée en JPEG (${(sent.data.length * 0.75 / 1024).toFixed(0)} Ko)`);
  const r = await page.evaluate(() => ({
    katex: document.querySelectorAll("#tab-note .katex").length,
    mermaid: !!document.querySelector('#tab-note .diagram[data-kind="mermaid"] svg'),
    svgFig: !!document.querySelector("#tab-note figure.svg-fig svg text"),
    table: !!document.querySelector("#tab-note table"),
    script: !!document.querySelector("#tab-note script"),
    xss: window.__xss ?? null,
    status: document.getElementById("result-msg").textContent,
  }));
  check(r.katex >= 2, `formules LaTeX rendues (${r.katex})`);
  check(r.mermaid, "schéma Mermaid rendu en SVG");
  const mm = await page.evaluate(() => {
    const svg = document.querySelector('#tab-note .diagram[data-kind="mermaid"] svg');
    const rect = svg.querySelector("rect, path.label-container, .node rect");
    return { text: svg.textContent, fill: rect ? getComputedStyle(rect).fill : null, w: svg.getBoundingClientRect().width };
  });
  check(/Preheat zone/.test(mm.text) && /Reaction zone/.test(mm.text) && /Post flame zone/.test(mm.text), "schéma Mermaid : les 3 libellés sont présents");
  check(mm.fill && mm.fill !== "rgb(0, 0, 0)", `schéma Mermaid : formes colorées, pas noires (fill=${mm.fill})`);
  check(r.svgFig, "schéma SVG du modèle affiché avec ses textes");
  check(r.table, "tableau rendu");
  check(!r.script && r.xss === null, "aucun script exécuté depuis le SVG hostile");
  console.log("     statut :", r.status);
  await page.screenshot({ path: path.join(OUT, "3-result.png"), fullPage: true });

  // 3b. T4 : schémas découpés dans la photo
  const { boxToPixels } = await import("../../src/figures.js");
  const pageDims = await page.$eval("#result-img", i => ({ w: i.naturalWidth, h: i.naturalHeight }));
  // Découpe attendue = dessin + TOUS ses libellés, y compris celui d'un bloc orphelin fusionné :
  // ymin 100, xmin min(200,100,300)=100, ymax max(500,700,560)=700, xmax max(800,300,500)=800
  const want = boxToPixels([100, 100, 700, 800], pageDims.w, pageDims.h);
  const boxOnly = boxToPixels([100, 200, 500, 800], pageDims.w, pageDims.h);
  await page.waitForSelector("#tab-note figure.figure img.fig-img", { timeout: 20000 });
  // T6 : le redessin se lance seul pour chaque schéma découpé ; on attend qu'il soit prêt (ou en échec)
  await page.waitForFunction(() => {
    const b = document.querySelector("#tab-note figure.figure .fig-bar button:nth-child(2)");
    return b && !/en cours/.test(b.textContent);
  }, { timeout: 60000 });
  const redo = await page.evaluate(async () => {
    const f = document.querySelector("#tab-note figure.figure"), img = f.querySelector("img.fig-img");
    const [bo, br] = f.querySelectorAll(".fig-bar button");
    const res = { text: br.textContent, enabled: !br.disabled, on: br.classList.contains("on"), src: img.src, w: img.naturalWidth };
    const redoSrc = img.src;
    bo.click(); await new Promise(r => setTimeout(r, 200));
    res.backToOriginal = img.src !== redoSrc && bo.classList.contains("on");
    br.click(); await new Promise(r => setTimeout(r, 200));
    res.backToRedo = img.src === redoSrc && br.classList.contains("on");
    bo.click(); await new Promise(r => setTimeout(r, 300)); // les contrôles T4 ci-dessous mesurent le découpage d'origine
    return res;
  });
  check(redo.text === "Redessiné" && redo.enabled && redo.on, `T6 : le redessin automatique est prêt et affiché (bouton « ${redo.text} »)`);
  check(redo.w > 0 && redo.src.startsWith("blob:"), `T6 : l'image redessinée est un SVG chargé (${redo.w} px de large)`);
  check(redo.backToOriginal && redo.backToRedo, "T6 : la bascule Original / Redessiné fonctionne dans les deux sens");
  const figs = await page.$$eval("#tab-note figure.figure", fs => fs.map(f => ({
    img: f.querySelector("img.fig-img") ? { w: f.querySelector("img.fig-img").naturalWidth, h: f.querySelector("img.fig-img").naturalHeight } : null,
    caption: f.querySelector("figcaption")?.textContent ?? null,
    labels: f.querySelector(".fig-labels summary")?.textContent ?? null,
    buttons: [...f.querySelectorAll(".fig-bar button")].map(b => ({ text: b.textContent, disabled: b.disabled })),
    note: f.querySelector("p.msg")?.textContent ?? null,
    injected: !!f.querySelector("img[onerror], [onerror]"),
    katexLabels: f.querySelectorAll(".fig-labels .katex").length,
    unreadable: !!f.querySelector("p.err"),
  })));
  check(figs.length === 2, `T4 : 2 blocs affichés, le bloc « libellé seul » est fusionné dans son schéma (${figs.length})`);
  check(!figs.some(f => f.unreadable), "T4 : plus aucun schéma illisible après le nouvel essai");
  check(figs[0].img && figs[0].img.h > boxOnly.h, `T4 : les libellés situés hors du dessin ne sont plus coupés (hauteur ${figs[0].img?.h} > ${boxOnly.h} du dessin seul)`);
  check(figs[0].katexLabels >= 1, "T4 : le libellé T_{high} est rendu comme formule (KaTeX)");
  check(figs[0].img && figs[0].img.w === want.w && figs[0].img.h === want.h,
    `T4 : le schéma est découpé à la bonne taille (${figs[0].img?.w}x${figs[0].img?.h}, attendu ${want.w}x${want.h} sur une page ${pageDims.w}x${pageDims.h})`);
  check(figs[0].img.w < pageDims.w && figs[0].img.h < pageDims.h, "T4 : le découpage est plus petit que la page entière");
  check(figs[0].caption === "Tube <img src=x onerror=alert(1)>" && !figs[0].injected, "T4 : légende affichée comme texte, rien d'injecté");
  check(figs[0].labels === "Libellés (3)", `T4 : 3 libellés listés = 2 d'origine + 1 fusionné (${figs[0].labels})`);
  check(figs[0].buttons.length === 2 && /Redessiné/.test(figs[0].buttons[1].text), "T4 : bascule Original / Redessiné présente");
  check(figs[1].img === null && /non découpé/.test(figs[1].note ?? "") && figs[1].caption === "Sans position valide", "T4 : boîte invalide -> pas de découpe, légende conservée");
  await page.screenshot({ path: path.join(OUT, "4-figures.png"), fullPage: true });

  // 4. onglet image
  await page.click('[data-tab="image"]');
  const imgOk = await page.evaluate(() => { const i = document.getElementById("result-img"); return i.complete && i.naturalWidth > 500; });
  check(imgOk, "onglet Image : page recadrée disponible");

  // T9 : enregistrer, ajouter une 2e page au même chapitre, défiler entre les pages (barre d'icônes, indicateur), recharger, modifier, supprimer
  page.on("dialog", d => d.accept());
  const mdBefore = await page.$eval("#md", el => el.value);
  await page.click("#res-save");
  await page.waitForSelector("#save-dlg[open]");
  const dlg0 = await page.evaluate(() => ({ title: document.getElementById("sv-title").value, newSubjVisible: !document.getElementById("sv-new-subject").hidden }));
  check(dlg0.title.length > 0 && dlg0.newSubjVisible, `T9 : boîte Enregistrer ouverte, titre proposé (« ${dlg0.title.slice(0, 30)} »), création de matière proposée`);
  await page.type("#sv-new-subject", "Combustion <b>test</b>");
  await page.type("#sv-new-chapter", "Chapitre 8");
  await page.click('input[name="sv-type"][value="exercise"]');
  await page.click("#sv-ok");
  await page.waitForFunction(() => document.querySelectorAll(".page[data-note-id]").length === 1 && document.getElementById("chapter-title").textContent.includes("Chapitre 8"), { timeout: 20000 });
  const t1 = await page.$eval("#chapter-title", el => el.textContent);
  check(t1 === "Combustion <b>test</b> › Chapitre 8", `T9 : après l'enregistrement, le chapitre s'ouvre (« ${t1} »), nom affiché comme texte`);
  // 2e page dans le même chapitre
  await page.evaluate(() => document.getElementById("add-page").click());
  await (await page.$("#file")).uploadFile(PHOTO);
  await page.waitForSelector("#screen-crop:not([hidden])", { timeout: 60000 });
  await page.click("#crop-ok");
  await page.waitForFunction(() => document.getElementById("res-save") && /^Terminé/.test(document.getElementById("result-msg")?.textContent || ""), { timeout: 60000 });
  await page.click("#res-save");
  await page.waitForSelector("#save-dlg[open]");
  const preset = await page.evaluate(() => ({ chapter: document.getElementById("sv-chapter").selectedOptions[0].textContent, subject: document.getElementById("sv-subject").selectedOptions[0].textContent }));
  check(preset.chapter === "Chapitre 8" && preset.subject === "Combustion <b>test</b>", "T9 : la boîte Enregistrer propose le chapitre en cours");
  await page.click("#sv-ok");
  await page.waitForFunction(() => document.querySelectorAll(".page[data-note-id]").length === 2, { timeout: 20000 });
  await page.waitForFunction(() => [...document.querySelectorAll(".page")].every(p => p.querySelector(".tabpane.note figure.figure img")), { timeout: 30000 });
  const bar = await page.evaluate(() => {
    const pgs = [...document.querySelectorAll(".page")], b = pgs[0].querySelector(".page-bar");
    return {
      n: pgs.length, sticky: getComputedStyle(b).position === "sticky", nums: pgs.map(p => p.querySelector(".pnum").textContent),
      labels: [...b.querySelectorAll("button")].map(x => x.getAttribute("aria-label")), noText: [...b.querySelectorAll("button")].every(x => x.textContent.trim() === "" && x.querySelector("svg")),
    };
  });
  check(bar.n === 2 && bar.nums.join() === "1/2,2/2", `T9 : 2 pages à la suite dans le chapitre, numérotées (${bar.nums})`);
  check(bar.sticky && bar.noText && ["Accueil", "Transcription", "Image de la page", "Markdown", "Retranscrire cette page", "Copier le Markdown"].every(l => bar.labels.includes(l)), "T9 : barre d'icônes (sans texte, avec libellés accessibles) collée en haut de chaque page");
  await page.evaluate(() => window.scrollTo(0, 0));
  await new Promise(r => setTimeout(r, 400));
  await page.evaluate(() => window.scrollTo(0, document.querySelectorAll(".page")[1].offsetTop - 20));
  await page.waitForFunction(() => document.getElementById("page-indicator").textContent === "Page 2 / 2" && document.getElementById("page-indicator").classList.contains("show"), { timeout: 4000 });
  const ind = await page.$eval("#page-indicator", el => el.textContent);
  check(ind === "Page 2 / 2", `T9 : l'indicateur affiche la page courante (« ${ind} »)`);
  await new Promise(r => setTimeout(r, 2600));
  check(!(await page.$eval("#page-indicator", el => el.classList.contains("show"))), "T9 : l'indicateur disparaît au bout de 2 s");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() => document.getElementById("page-indicator").textContent === "Page 1 / 2", { timeout: 4000 });
  check(true, "T9 : en remontant, l'indicateur repasse à « Page 1 / 2 »");
  // rechargement : bibliothèque, ouverture, texte et schémas des 2 pages
  await page.evaluate(() => document.querySelector(".page-bar button[aria-label=Accueil]").click());
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector(".lib-open");
  await page.evaluate(() => document.querySelectorAll("#library details").forEach(d => { d.open = true; }));
  check((await page.$$(".lib-open")).length === 2, "T9 : après rechargement, les 2 pages sont dans la bibliothèque");
  await page.evaluate(() => document.querySelectorAll(".lib-open")[1].click());
  await page.waitForFunction(() => document.querySelectorAll(".page[data-note-id]").length === 2 && [...document.querySelectorAll(".page")].every(p => p.querySelector("textarea.md").value.length > 0 && p.querySelector(".tabpane.note figure.figure img")), { timeout: 30000 });
  const back = await page.evaluate(() => [...document.querySelectorAll(".page textarea.md")].map(t => t.value));
  check(back.length === 2 && back.every(v => v === mdBefore), "T9 : les 2 pages rouvertes retrouvent leur texte (et leurs schémas)");
  await page.evaluate(() => { const t = document.querySelectorAll(".page textarea.md")[1]; t.value += "\n\nAJOUT-T9"; t.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForFunction(() => new Promise(res => { const r = indexedDB.open("kankre"); r.onsuccess = () => { const q = r.result.transaction("notes").objectStore("notes").getAll(); q.onsuccess = () => { r.result.close(); res(q.result.filter(n => n.markdown.includes("AJOUT-T9")).length === 1); }; }; }), { timeout: 8000, polling: 300 });
  check(true, "T9 : une modification du texte d'une page est enregistrée automatiquement (cette page seulement)");
  // réordonner depuis l'accueil, puis supprimer une page depuis la vue chapitre
  const idsBefore = await page.evaluate(() => [...document.querySelectorAll(".page")].map(p => p.dataset.noteId));
  await page.evaluate(() => document.querySelector(".page-bar button[aria-label=Accueil]").click());
  await page.waitForSelector('button[aria-label^="Descendre la page"]');
  const ends = await page.evaluate(() => { const up = [...document.querySelectorAll('button[aria-label^="Monter la page"]')], down = [...document.querySelectorAll('button[aria-label^="Descendre la page"]')]; return { upFirst: up[0].disabled, upLast: up[1].disabled, downFirst: down[0].disabled, downLast: down[1].disabled }; });
  check(ends.upFirst && !ends.upLast && !ends.downFirst && ends.downLast, "T9 : boutons ▲ ▼ de la bibliothèque : désactivés aux extrémités seulement");
  // glisser-déposer : appui long sur la 1re page, glisser sous la 2e, relâcher
  await page.evaluate(() => { document.querySelectorAll("#library details").forEach(d => { d.open = true; }); });
  const orderInDb = () => page.evaluate(() => new Promise(res => { const r = indexedDB.open("kankre"); r.onsuccess = () => { const q = r.result.transaction("notes").objectStore("notes").getAll(); q.onsuccess = () => { r.result.close(); res(q.result.sort((a, b) => (a.order ?? a.created) - (b.order ?? b.created)).map(n => n.id)); }; }; }));
  const dbBefore = await orderInDb();
  const rowsBox = () => page.evaluate(() => [...document.querySelectorAll("li.lib-note .lib-open")].map(b => { const r = b.getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 }; }));
  let rows = await rowsBox();
  await page.mouse.move(rows[0].x, rows[0].y);
  await page.mouse.down();
  await new Promise(r => setTimeout(r, 200));
  check(!(await page.$eval("li.lib-note", li => li.classList.contains("dragging"))), "T9 : un appui trop court ne déclenche pas le glissement");
  await new Promise(r => setTimeout(r, 450));
  check(await page.$eval("li.lib-note", li => li.classList.contains("dragging")), "T9 : l'appui long active le glissement (page surélevée)");
  await page.mouse.move(rows[0].x, rows[1].y + 25, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector("li.lib-note.dragging"));
  await new Promise(r => setTimeout(r, 300));
  const dbDragged = await orderInDb();
  check(dbDragged[0] === dbBefore[1] && dbDragged[1] === dbBefore[0], "T9 : glisser-déposer : la page est déplacée et l'ordre enregistré");
  const domOrder = await page.evaluate(() => [...document.querySelectorAll("li.lib-note")].map(li => li.dataset.noteId));
  check(domOrder.join() === dbDragged.join(), "T9 : la liste affichée reflète le nouvel ordre");
  const openedAfterDrag = await page.evaluate(() => !document.getElementById("screen-pages") || document.getElementById("screen-pages").hidden);
  check(openedAfterDrag, "T9 : relâcher après un glissement n'ouvre pas la page");
  // un simple tap ouvre toujours la page (pas de glissement)
  await page.evaluate(() => document.querySelector('button[aria-label^="Descendre la page"]').click());
  for (let k = 0; k < 40 && (await orderInDb()).join() !== dbBefore.join(); k++) await new Promise(r => setTimeout(r, 150));
  await new Promise(r => setTimeout(r, 300));
  await page.evaluate(() => { document.querySelectorAll("#library details").forEach(d => { d.open = true; }); document.querySelector(".lib-open").click(); });
  await page.waitForFunction(() => document.querySelectorAll(".page[data-note-id]").length === 2, { timeout: 20000 });
  const idsAfter = await page.evaluate(() => [...document.querySelectorAll(".page")].map(p => p.dataset.noteId));
  check(idsAfter[0] === idsBefore[0] && idsAfter[1] === idsBefore[1], "T9 : « Descendre » dans la bibliothèque rétablit l'ordre d'origine (après le glisser-déposer)");
  await page.evaluate(() => document.querySelector('.page .page-bar button[aria-label="Supprimer cette page"]').click());
  await page.waitForFunction(() => document.querySelectorAll(".page").length === 1, { timeout: 8000 });
  const left = await page.evaluate(() => ({ id: document.querySelector(".page").dataset.noteId, num: document.querySelector(".pnum").textContent }));
  check(left.id === idsBefore[1] && left.num === "", "T9 : suppression d'une page depuis le chapitre : la bonne page reste, numérotation mise à jour");
  const inDb = await page.evaluate(() => new Promise(res => { const r = indexedDB.open("kankre"); r.onsuccess = () => { const tx = r.result.transaction(["notes", "photos"]); const a = tx.objectStore("notes").count(), b = tx.objectStore("photos").count(); tx.oncomplete = () => { r.result.close(); res([a.result, b.result]); }; }; }));
  check(inDb[0] === 1 && inDb[1] === 1, `T9 : la page supprimée l'est aussi de la base, photos comprises (${inDb})`);
  await page.evaluate(() => document.querySelector(".page-bar button[aria-label=Accueil]").click());
  // recherche plein texte depuis l'accueil
  const word = await page.evaluate(() => new Promise(res => { const r = indexedDB.open("kankre"); r.onsuccess = () => { const q = r.result.transaction("notes").objectStore("notes").getAll(); q.onsuccess = () => { r.result.close(); const n = q.result[0]; res((n.title + " " + n.markdown).match(/[A-Za-zÀ-ÿ]{5,}/)?.[0] ?? n.title); }; }; }));
  await page.waitForSelector("#search");
  await page.type("#search", word.toUpperCase());
  await page.waitForFunction(() => !document.getElementById("search-results").hidden && document.querySelector("#search-results button"), { timeout: 8000 });
  check(await page.$eval("#library", e => !e.hidden && !!e.querySelector(".lib-subject")), "T10 : pendant la recherche, l'arborescence reste affichée sous les résultats");
  check(await page.evaluate(() => { const r = document.getElementById("search-results"), l = document.getElementById("library"); return !!(r.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING); }), "T10 : les résultats sont au-dessus de l'arborescence");
  const snip = await page.$eval("#search-results button span", s => ({ text: s.textContent, bold: [...s.querySelectorAll("b")].map(b => b.textContent.toLowerCase()) }));
  check(!/```|\$|^#|box:|\*\*/.test(snip.text) && snip.bold.length > 0 && snip.bold.every(b => b === word.toLowerCase()), `T10 : extrait lisible, mot en gras (« ${snip.text.slice(0, 60)}… », gras : ${snip.bold.join(",")})`);
  await page.evaluate(() => document.querySelector("#search-results button").click());
  await page.waitForFunction(() => document.querySelectorAll(".page[data-note-id]").length === 1, { timeout: 20000 });
  check(true, `T10 : un résultat de recherche (« ${word} ») ouvre la page correspondante`);
  await page.evaluate(() => document.querySelector(".page-bar button[aria-label=Accueil]").click());
  await page.evaluate(() => { const s = document.getElementById("search"); s.value = ""; s.dispatchEvent(new Event("input")); });
  await page.waitForFunction(() => document.getElementById("search-results").hidden && !document.getElementById("library").hidden, { timeout: 8000 });
  check(await page.evaluate(() => !!document.querySelector("#library .lib-subject")), "T10 : l'arborescence est toujours là une fois la recherche effacée");
  check(true, "T10 : effacer la recherche ré-affiche la bibliothèque");
  // T11 : export ZIP, suppression de tout, puis import
  await page.evaluate(() => document.getElementById("btn-settings").click());
  await page.evaluate(() => document.getElementById("bk-export").click());
  await page.waitForFunction(() => !document.getElementById("bk-save").hidden, { timeout: 20000 });
  const dlDir = mkdtempSync(path.join(tmpdir(), "kankre-dl-"));
  await (await page.createCDPSession()).send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dlDir });
  await page.evaluate(() => document.getElementById("bk-link").click());
  let dlName = null;
  for (let k = 0; k < 60 && !dlName; k++) { dlName = readdirSync(dlDir).find(f => /^kankre-.*\.zip$/.test(f)); if (!dlName) await new Promise(r => setTimeout(r, 200)); }
  const zipBuf = readFileSync(path.join(dlDir, dlName)); rmSync(dlDir, { recursive: true, force: true });  check(zipBuf.subarray(0, 2).toString() === "PK" && !zipBuf.toString("latin1").includes("AIza"), `T11 : l'export est un ZIP (${zipBuf.length} octets) sans clé API`);
  check(await page.$eval("#bk-link", a => /^kankre-\d{4}-\d{2}-\d{2}\.zip$/.test(a.download)), "T11 : nom de fichier daté");
  await page.evaluate(() => document.getElementById("settings").close());  await page.waitForSelector('button[aria-label^="Supprimer la matière"]');
  await page.evaluate(() => document.querySelector('button[aria-label^="Supprimer la matière"]').click());
  await page.waitForFunction(() => !document.querySelector(".lib-subject"));
  check(true, "T9 : suppression d'une matière (avec confirmation) : l'arborescence est vide");
  const zipPath = path.join(tmpdir(), `kankre-e2e-${process.pid}.zip`);
  writeFileSync(zipPath, zipBuf);
  await page.evaluate(() => document.getElementById("btn-settings").click());
  await (await page.$("#bk-file")).uploadFile(zipPath);
  await page.waitForFunction(() => /Import terminé/.test(document.getElementById("bk-msg").textContent), { timeout: 20000 });
  const impMsg = await page.$eval("#bk-msg", e => e.textContent);
  check(/1 page\(s\) ajoutée\(s\), 0 déjà/.test(impMsg), `T11 : import dans une bibliothèque vide (« ${impMsg} »)`);
  check(await page.evaluate(() => !!document.querySelector(".lib-subject")), "T11 : la matière réapparaît dans la bibliothèque");
  await (await page.$("#bk-file")).uploadFile(zipPath);
  await page.waitForFunction(() => /0 page\(s\) ajoutée\(s\), 1 déjà/.test(document.getElementById("bk-msg").textContent), { timeout: 20000 });
  check(true, "T11 : réimporter la même sauvegarde ne duplique rien");
  writeFileSync(zipPath, "ceci n'est pas un zip");
  await (await page.$("#bk-file")).uploadFile(zipPath);
  await page.waitForFunction(() => document.getElementById("bk-msg").classList.contains("err"), { timeout: 20000 });
  check(true, "T11 : un fichier invalide est refusé avec un message");
  unlinkSync(zipPath);
  await page.evaluate(() => document.getElementById("settings").close());
  // T1 : la clé saisie est enregistrée tout de suite et survit à un rechargement
  await page.click("#btn-settings");
  await page.$eval("#set-key", el => { el.value = ""; });
  await page.type("#set-key", "AIza-persist-test");
  const keyMsg = await page.$eval("#set-msg", el => el.textContent);
  check(/Clé enregistrée/.test(keyMsg), `T1 : message de confirmation affiché ("${keyMsg.slice(0, 40)}…")`);
  await page.reload({ waitUntil: "networkidle0" });
  const savedKey = await page.evaluate(() => JSON.parse(localStorage.getItem("kankre.settings")).apiKey);
  check(savedKey === "AIza-persist-test", "T1 : la clé est retrouvée après rechargement");
  await page.click("#btn-settings");
  check(await page.$eval("#set-key", el => el.value) === "AIza-persist-test", "T1 : le champ est pré-rempli à la réouverture des réglages");

  // T13 : détection automatique des bords sur une photo synthétique (feuille penchée sur un bureau brun)
  const deskB64 = await page.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 900; c.height = 700; const x = c.getContext("2d");
    x.fillStyle = "#6b4f33"; x.fillRect(0, 0, 900, 700);
    x.fillStyle = "#eeebe3"; x.beginPath(); x.moveTo(150, 90); x.lineTo(760, 120); x.lineTo(790, 600); x.lineTo(120, 570); x.closePath(); x.fill();
    x.strokeStyle = "#333"; x.lineWidth = 3; for (let y = 170; y < 540; y += 38) { x.beginPath(); x.moveTo(190, y); x.lineTo(720, y + 6); x.stroke(); }
    return (await new Promise(r => c.toBlob(r, "image/png"))).arrayBuffer().then(b => { let s = ""; const u8 = new Uint8Array(b); for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); });
  });
  const deskPath = path.join(tmpdir(), `kankre-desk-${process.pid}.png`); writeFileSync(deskPath, Buffer.from(deskB64, "base64"));
  await page.evaluate(() => { const h = document.querySelector(".page-bar button[aria-label=Accueil]"); if (h) h.click(); });
  await (await page.$("#file")).uploadFile(deskPath);
  await page.waitForFunction(() => !document.getElementById("screen-crop").hidden && document.getElementById("crop-canvas").dataset.corners, { timeout: 20000 });
  const auto = await page.evaluate(() => ({ c: JSON.parse(document.getElementById("crop-canvas").dataset.corners), msg: document.getElementById("crop-msg").textContent }));
  const paperQ = [[150, 90], [760, 120], [790, 600], [120, 570]];
  check(/détectés automatiquement/.test(auto.msg), `T13 : message « ${auto.msg} »`);
  check(auto.c.every((p, i) => Math.hypot(p.x - paperQ[i][0], p.y - paperQ[i][1]) < 30), `T13 : les 4 coins tombent sur la feuille (${auto.c.map(p => Math.round(p.x) + "," + Math.round(p.y)).join(" | ")})`);
  await page.evaluate(() => document.getElementById("crop-reset").click());
  await page.evaluate(() => document.getElementById("crop-auto").click());
  const again = await page.evaluate(() => JSON.parse(document.getElementById("crop-canvas").dataset.corners));
  check(again.every((p, i) => Math.hypot(p.x - paperQ[i][0], p.y - paperQ[i][1]) < 30), "T13 : « Détecter la page » replace les coins après « Page entière »");
  await page.evaluate(() => document.getElementById("crop-cancel").click());
  unlinkSync(deskPath);
  // R5 : onglet Réviser. Les pages enregistrées aujourd'hui sont dues demain ; on avance l'horloge de l'application d'un jour.
  await page.evaluate(() => document.getElementById("tab-review").click());
  check(await page.evaluate(() => document.getElementById("tab-review").getAttribute("aria-selected") === "true" && !document.getElementById("screen-review").hidden && document.getElementById("screen-home").hidden), "R5 : l'onglet Réviser s'ouvre");
  check(await page.evaluate(() => /Rien à réviser aujourd'hui/.test(document.getElementById("review-list").textContent) && /demain, le \d\d\/\d\d/.test(document.getElementById("review-list").textContent) && document.getElementById("review-badge").hidden), "R5 : le jour même, rien n'est dû ; la prochaine date est annoncée, pas de pastille");
  await page.evaluate(() => document.querySelector("#review-list a[role=button]").click());
  await page.waitForSelector("#review-list .review-card");
  check(await page.evaluate(() => /Révision en avance/.test(document.getElementById("review-list").textContent) && document.getElementById("review-badge").hidden), "R8 : « Réviser en avance » liste les pages prévues demain, sans pastille");
  await page.evaluate(() => document.getElementById("tab-courses").click());
  await page.evaluate(() => { const D = Date; window.__RealDate = D; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + 86400000); } static now() { return D.now() + 86400000; } }; });
  await page.evaluate(() => document.getElementById("tab-review").click());
  await page.waitForSelector("#review-list .review-card");
  const rv = await page.evaluate(() => ({ cards: [...document.querySelectorAll("#review-list .review-card")].map(c => c.textContent), badge: document.getElementById("review-badge").textContent, hidden: document.getElementById("review-badge").hidden, imgs: document.querySelectorAll("#review-list img").length }));
  check(rv.cards.length >= 1 && rv.cards.every(c => /^.+ › .+Pages? [\d, ]+ sur \d+(en retard de \d+ jours?)?Réviser$/.test(c)), `R5 : le lendemain, la liste donne chapitre et numéros de pages (« ${rv.cards[0]} »)`);
  check(rv.imgs === 0 && !rv.hidden && Number(rv.badge) >= 1, `R5 : aucune image dans la liste, pastille à ${rv.badge}`);
  // R6 : séance d'un chapitre : numéros seuls, puis révéler, noter, corriger
  await page.evaluate(() => document.querySelector("#review-list .review-card button").click());
  await page.waitForSelector("#review-session .review-intro");
  const intro = await page.evaluate(() => ({ list: document.getElementById("review-list").hidden, text: document.getElementById("review-session").textContent, imgs: document.querySelectorAll("#review-session img").length, notes: document.querySelectorAll("#review-session .review-page").length }));
  check(intro.list && /Pages? [\d, ]+ sur \d+/.test(intro.text) && intro.notes === 0 && intro.imgs === 0, "R6 : avant de révéler, seulement chapitre et numéros de pages (aucune page, aucune image)");
  await page.evaluate(() => [...document.querySelectorAll("#review-session button")].find(b => b.textContent === "Révéler les pages").click());
  await page.waitForSelector("#review-session .review-page .grades button");
  const shown = await page.evaluate(() => ({ pages: document.querySelectorAll("#review-session .review-page").length, grades: [...document.querySelector("#review-session .grades").children].map(b => b.textContent), hasText: document.querySelector("#review-session .review-page .note").textContent.trim().length > 0 }));
  check(shown.pages >= 1 && shown.hasText && shown.grades.join("|") === "1 · Oublié|2 · Très difficile|3 · Difficile|4 · Bien|5 · Facile", "R6 : « Révéler les pages » affiche les pages avec les notes 1 à 5");
  check(await page.evaluate(() => [...document.querySelectorAll("#review-session .grades button, #review-session .back, #review-session button.primary")].every(b => b.getBoundingClientRect().height >= 44) && !/[←✓]/.test(document.getElementById("review-session").innerText)), "U6 : séance : boutons ≥ 44 px, plus de glyphes ← ✓");
  const badgeBefore = Number(await page.evaluate(() => document.getElementById("review-badge").textContent));
  await page.evaluate(() => document.querySelector("#review-session .grades button:nth-child(4)").click());
  await page.waitForFunction(() => /Prochaine révision : demain, le/.test(document.querySelector("#review-session .review-next").textContent));
  check(await page.evaluate(() => document.querySelector("#review-session .grades button:nth-child(4)").getAttribute("aria-pressed") === "true"), "R6 : la note 4 est enregistrée, la prochaine date s'affiche (demain)");
  await page.evaluate(() => document.querySelector("#review-session .grades button:nth-child(5)").click());
  await page.waitForFunction(() => /Prochaine révision : (demain|dans \d+ jours?), le/.test(document.querySelector("#review-session .review-next").textContent) && document.querySelector("#review-session .grades button:nth-child(5)").getAttribute("aria-pressed") === "true");
  check(await page.evaluate(() => document.querySelector("#review-session .grades button:nth-child(4)").getAttribute("aria-pressed") === "false"), "R6 : la note du jour peut être corrigée (4 puis 5)");
  await page.waitForFunction(() => /Chapitre terminé/.test(document.getElementById("review-session").textContent));
  await page.evaluate(() => [...document.querySelectorAll("#review-session button")].find(b => b.textContent === "Retour à la liste").click());
  await page.waitForFunction(() => !document.getElementById("review-list").hidden && document.getElementById("review-session").hidden);
  const after = await page.evaluate(() => ({ text: document.getElementById("review-list").textContent, hidden: document.getElementById("review-badge").hidden, badge: document.getElementById("review-badge").textContent }));
  check(badgeBefore >= 1 && (after.hidden ? 0 : Number(after.badge)) < badgeBefore && (!/Pages? [\d, ]+ sur/.test(after.text) || !after.hidden), "R6 : le chapitre noté disparaît de la liste et la pastille diminue");  await page.evaluate(() => document.getElementById("tab-courses").click());
  check(await page.evaluate(() => !document.getElementById("screen-home").hidden && document.getElementById("screen-review").hidden && !document.getElementById("tabs").hidden), "R5 : retour à Mes cours");
  await page.evaluate(() => { window.Date = window.__RealDate; });  // U1 : thèmes clair/sombre selon l'iPhone, polices embarquées, mouvement réduit
  const colors = () => page.evaluate(() => { const c = s => getComputedStyle(document.body)[s]; return { bg: c("backgroundColor"), fg: c("color"), font: c("fontFamily") }; });
  const lumOf = rgb => { const [r, g, b] = rgb.match(/\d+/g).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratioOf = (a, b) => { const [x, y] = [lumOf(a), lumOf(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
  const dk = await colors();
  check(lumOf(dk.bg) < 0.05 && lumOf(dk.fg) > 0.6 && ratioOf(dk.bg, dk.fg) >= 4.5, `U1 : thème sombre (fond ${dk.bg}, texte ${dk.fg})`);
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  const lt = await colors();
  check(lumOf(lt.bg) > 0.85 && lumOf(lt.fg) < 0.1 && ratioOf(lt.bg, lt.fg) >= 4.5, `U1 : thème clair (fond ${lt.bg}, texte ${lt.fg})`);
  check(/Atkinson Hyperlegible/.test(lt.font) && await page.evaluate(async () => { await document.fonts.load('600 20px "Crimson Pro"'); await document.fonts.load('400 17px "Atkinson Hyperlegible"'); return document.fonts.check('400 17px "Atkinson Hyperlegible"') && document.fonts.check('600 20px "Crimson Pro"'); }), "U1 : polices Atkinson Hyperlegible et Crimson Pro chargées en local");
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  check(await page.evaluate(() => [...document.querySelectorAll("button")].every(b => parseFloat(getComputedStyle(b).transitionDuration) === 0)), "U1 : mouvement réduit : aucune transition sur les boutons");
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);  // U3 : barre d'onglets en bas, en-tête, zones tactiles et absence de défilement horizontal à 375 px
  await page.setViewport({ width: 375, height: 812 });
  await page.evaluate(() => document.getElementById("tab-courses").click());
  const tapAudit = () => page.evaluate(() => [...document.querySelectorAll("button, a[href], input:not([type=hidden]):not([hidden]), select, textarea, summary, [role=tab]")]
    .filter(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && !e.closest("[hidden]") && !e.closest("dialog:not([open])") && !e.closest("label.btn") && !(e.type === "radio" || e.type === "checkbox"); })
    .map(e => { const r = e.getBoundingClientRect(); return { n: (e.id || e.className || e.tagName) + ":" + (e.getAttribute("aria-label") || e.textContent.trim().slice(0, 20)), w: Math.round(r.width), h: Math.round(r.height) }; })
    .filter(x => x.w < 44 || x.h < 44));
  for (const screen of ["home", "review"]) {
    if (screen === "review") await page.evaluate(() => document.getElementById("tab-review").click());
    const nav = await page.evaluate(() => { const n = document.getElementById("tabs"), r = n.getBoundingClientRect(); return { hidden: n.hidden, pos: getComputedStyle(n).position, bottom: Math.round(r.bottom), vh: document.documentElement.clientHeight, labels: [...n.querySelectorAll("button")].map(b => b.textContent.trim().replace(/\d+$/, "")), svg: n.querySelectorAll("svg[aria-hidden=true]").length, hscroll: document.documentElement.scrollWidth > innerWidth }; });
    check(!nav.hidden && nav.pos === "fixed" && Math.abs(nav.bottom - nav.vh) <= 1 && nav.labels.join("|") === "Mes cours|Réviser" && nav.svg === 2, `U3 : barre d'onglets en bas (${screen}) ${JSON.stringify(nav)}`);
    check(!nav.hscroll, `U3 : pas de défilement horizontal à 375 px (${screen})`);
    const small = await tapAudit();
    check(small.length === 0, `U3 : zones tactiles ≥ 44 px (${screen})` + (small.length ? " : " + JSON.stringify(small.slice(0, 5)) : ""));
  }
  await page.evaluate(() => { document.getElementById("tab-courses").click(); document.querySelectorAll("#library details").forEach(d => { d.open = true; }); });
  for (const id of ["settings", "save-dlg"]) {
    await page.evaluate(i => { const d = document.getElementById(i); if (i === "save-dlg") { d.querySelectorAll("input[type=text]").forEach(x => { x.hidden = false; }); } d.showModal(); }, id);
    const smallDlg = await tapAudit(), inline = await page.evaluate(i => [...document.querySelectorAll(`#${i} label.inline`)].filter(l => l.getBoundingClientRect().height < 44).length, id);
    const fits = await page.evaluate(i => { const r = document.getElementById(i).getBoundingClientRect(); return r.width <= innerWidth && r.height <= innerHeight; }, id);
    check(smallDlg.length === 0 && inline === 0 && fits, `U7 : boîte « ${id} » à 375 px : zones ≥ 44 px, tient à l'écran` + (smallDlg.length ? " : " + JSON.stringify(smallDlg.slice(0, 4)) : ""));
    await page.evaluate(i => document.getElementById(i).close(), id);
  }  check(await page.evaluate(() => !/[▲▼✎🗑＋📷⚙←✓]/u.test(document.getElementById("screen-home").innerText) && document.querySelectorAll("#screen-home svg[aria-hidden=true]").length >= 5), "U4 : l'accueil et la bibliothèque n'utilisent plus d'emoji, seulement des icônes SVG");
  check(await page.evaluate(() => document.getElementById("btn-settings").querySelector("svg") && !/[⚙︎]/.test(document.getElementById("btn-settings").textContent)), "U3 : le bouton Réglages est une icône SVG");
  await page.evaluate(() => document.getElementById("tab-courses").click());
  await page.setViewport({ width: 800, height: 600 });  // U5 : lecture d'un chapitre en thème sombre : le texte des notes reste lisible (≥ 4,5:1)
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
  await page.evaluate(() => { document.getElementById("tab-courses").click(); document.querySelectorAll("#library details").forEach(d => { d.open = true; }); document.querySelector("#library .lib-open").click(); });
  await page.waitForSelector("#pages .page .note", { timeout: 10000 });
  const read = await page.evaluate(() => {
    const solid = e => { for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c && c !== "rgba(0, 0, 0, 0)" && c !== "transparent") return c; } return getComputedStyle(document.body).backgroundColor; };
    const els = [...document.querySelectorAll("#pages .note, #pages .note h1, #pages .note h2, #pages .note h3, #pages .note strong, #pages .note p, #pages .tabpane textarea, #chapter-title, #pages .pnum")];
    return els.filter(e => e.offsetParent !== null && e.textContent.trim()).map(e => ({ tag: e.tagName, fg: getComputedStyle(e).color, bg: solid(e) }));
  });
  const badRead = read.filter(r => ratioOf(r.fg, r.bg) < 4.5);
  check(read.length >= 2 && badRead.length === 0, `U5 : lecture en sombre, contraste ≥ 4,5:1 sur ${read.length} éléments` + (badRead.length ? " : " + JSON.stringify(badRead.slice(0, 3)) : ""));
  check(await page.evaluate(() => getComputedStyle(document.getElementById("chapter-title")).fontFamily.includes("Crimson Pro") && document.getElementById("tabs").hidden), "U5 : titre de chapitre en Crimson Pro, onglets du bas masqués pendant la lecture");
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  await page.evaluate(() => { const h = document.querySelector(".page-bar button[aria-label=Accueil]"); if (h) h.click(); });  // T10 : hors ligne — le service worker sert l'application sans réseau
  await page.waitForFunction(() => navigator.serviceWorker.controller, { timeout: 20000 }).catch(() => {});
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) { await page.reload({ waitUntil: "networkidle0" }); await page.waitForFunction(() => navigator.serviceWorker.controller, { timeout: 20000 }).catch(() => {}); }
  check(await page.evaluate(() => !!navigator.serviceWorker.controller), "T10 : le service worker contrôle la page");
  await page.setOfflineMode(true);
  try {
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#btn-settings", { timeout: 10000 });
    check(await page.evaluate(() => !!document.getElementById("screen-home") && document.querySelector("h1").textContent === "KanKre"), "T10 : l'application se recharge sans réseau");
    check(await page.evaluate(() => JSON.parse(localStorage.getItem("kankre.settings")).apiKey === "AIza-persist-test"), "T10 : les données locales sont intactes hors ligne");
    check(await page.evaluate(async () => { await document.fonts.load('600 20px "Crimson Pro"'); await document.fonts.load('700 17px "Atkinson Hyperlegible"'); return document.fonts.check('600 20px "Crimson Pro"') && document.fonts.check('700 17px "Atkinson Hyperlegible"'); }), "U8 : les polices embarquées se chargent hors ligne");
    await page.evaluate(() => document.getElementById("tab-review").click());
    await page.waitForFunction(() => document.querySelector("#review-list .review-card, #review-list .review-empty"), { timeout: 10000 });
    check(await page.evaluate(() => !document.getElementById("screen-review").hidden && document.getElementById("review-list").textContent.trim().length > 0), "R7 : l'onglet Réviser fonctionne hors ligne");
    await page.evaluate(() => document.getElementById("tab-courses").click());
  } finally { await page.setOfflineMode(false); }

  const handlers = await page.evaluate(() => window.__inlineHandlers);
  check(handlers.length === 0, "aucun gestionnaire d'événement en ligne inséré dans la page" + (handlers.length ? " : " + handlers.join(" | ") : ""));
  // Le message "inline event handler" est attendu avec le SVG piégé : la CSP bloque l'onload pendant que DOMPurify
  // lit le SVG dans un document inerte (le contrôle ci-dessus prouve que rien n'atteint la page). Toute autre violation échoue.
  const csp = problems.filter(p => /content security policy|refused to/i.test(p) && !(/inline event handler/i.test(p) && !process.env.NO_HOSTILE));
  check(csp.length === 0, "aucune violation de Content-Security-Policy" + (csp.length ? " : " + csp[0] : ""));
  const other = problems.filter(p => !/content security policy|refused to/i.test(p));
  if (other.length) console.log("     autres messages console :", other.slice(0, 5));
} finally {
  await browser.close();
  server.kill();
}
console.log(failures.length ? `\n${failures.length} échec(s)` : "\nTout est OK");
process.exit(failures.length ? 1 : 0);
