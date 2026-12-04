// Mesure de faisabilité du moteur Local (T12). Jetable : ne touche ni à la bibliothèque ni aux réglages de l'application.
import { env, AutoProcessor, AutoTokenizer, RawImage, Florence2ForConditionalGeneration, AutoModelForVision2Seq } from "@huggingface/transformers";

const $ = id => document.getElementById(id);
env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL("ort/", location.href).href; // moteur WASM servi par nous, pas par un CDN
env.backends.onnx.wasm.numThreads = 1; // pas d'isolation inter-origines sur GitHub Pages : un seul fil

const MODELS = {
  florence: { id: "onnx-community/Florence-2-base-ft", kind: "florence" },
  smol256: { id: "HuggingFaceTB/SmolVLM-256M-Instruct", kind: "smol" },
  smol500: { id: "HuggingFaceTB/SmolVLM-500M-Instruct", kind: "smol" },
};
const log = [];
const say = (m, replace = false) => { if (replace) log.pop(); log.push(m); $("log").textContent = log.join("\n"); };
const hasGpu = !!navigator.gpu;
$("env").textContent = `WebGPU : ${hasGpu ? "disponible" : "absent"} · cœurs : ${navigator.hardwareConcurrency ?? "?"} · mémoire (approx.) : ${navigator.deviceMemory ?? "inconnue"} Go`;
if (!hasGpu) $("device").value = "wasm";

let image = null;
$("file").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  $("preview").src = URL.createObjectURL(f); $("preview").hidden = false;
  image = await RawImage.fromBlob(f);
  say(`Photo chargée : ${image.width}×${image.height}`); $("run").disabled = false;
};

const progress = d => { if (d.status === "progress" && d.total) say(`Téléchargement ${d.file.split("/").pop()} : ${Math.round(d.loaded / 1048576)}/${Math.round(d.total / 1048576)} Mo`, log.at(-1)?.startsWith("Téléchargement")); };

$("run").onclick = async () => {
  $("run").disabled = true; $("out").textContent = ""; log.length = 0;
  const cfg = MODELS[$("model").value], device = $("device").value, t0 = performance.now();
  try {
    say(`Modèle ${cfg.id} · ${device}`);
    let text;
    if (cfg.kind === "florence") {
      const model = await Florence2ForConditionalGeneration.from_pretrained(cfg.id, { dtype: { embed_tokens: "fp16", vision_encoder: "fp16", encoder_model: "q4", decoder_model_merged: "q4" }, device, progress_callback: progress });
      const processor = await AutoProcessor.from_pretrained(cfg.id), tokenizer = await AutoTokenizer.from_pretrained(cfg.id);
      const t1 = performance.now(); say(`Modèle prêt en ${((t1 - t0) / 1000).toFixed(1)} s. Lecture…`);
      const vision = await processor(image), prompts = processor.construct_prompts("<OCR>"), inputs = tokenizer(prompts);
      const ids = await model.generate({ ...inputs, ...vision, max_new_tokens: 512 });
      text = tokenizer.batch_decode(ids, { skip_special_tokens: true })[0];
      say(`Lecture en ${((performance.now() - t1) / 1000).toFixed(1)} s.`);
    } else {
      const processor = await AutoProcessor.from_pretrained(cfg.id);
      const model = await AutoModelForVision2Seq.from_pretrained(cfg.id, { dtype: { embed_tokens: "fp16", vision_encoder: device === "webgpu" ? "q4" : "q8", decoder_model_merged: device === "webgpu" ? "q4" : "q8" }, device, progress_callback: progress });
      const t1 = performance.now(); say(`Modèle prêt en ${((t1 - t0) / 1000).toFixed(1)} s. Lecture…`);
      const messages = [{ role: "user", content: [{ type: "image" }, { type: "text", text: "Transcribe all the handwritten text in this image exactly, line by line. Write formulas in LaTeX." }] }];
      const prompt = processor.apply_chat_template(messages, { add_generation_prompt: true });
      const inputs = await processor(prompt, [image], { do_image_splitting: false });
      const out = await model.generate({ ...inputs, max_new_tokens: 512 });
      text = processor.batch_decode(out.slice(null, [inputs.input_ids.dims.at(-1), null]), { skip_special_tokens: true })[0];
      say(`Lecture en ${((performance.now() - t1) / 1000).toFixed(1)} s.`);
    }
    $("out").textContent = text;
    say(`Terminé. Total ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
  } catch (e) { say(`ÉCHEC : ${e?.message || e}`); } finally { $("run").disabled = false; }
};