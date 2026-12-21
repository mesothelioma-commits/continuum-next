// v0.81: the ComfyUI workflow for a picture that keeps one person's face, from their portrait
// (IP-Adapter "PLUS FACE"). Pure: builds the workflow object; src/shots.js sends it.

/** The node the face comes in through: extras/comfyui/cn_load_image_base64.py, installed in ComfyUI's custom_nodes. */
export const FACE_NODE = 'CN_LoadImageBase64';

/**
 * face     the portrait as base64 (no data: prefix)
 * weight   how strongly the face is kept, 0–1 (0.6 keeps the face and lets the prompt pose them)
 * The rest come from SillyTavern's Image Generation settings, so the same model and sampler are used.
 */
export function faceWorkflow({ prompt, negative = '', width = 832, height = 1216, face, model, steps = 25, cfg = 6, sampler = 'dpmpp_2m', scheduler = 'karras', seed = 0, weight = 0.6 }) {
    if (!face) throw new Error('No face picture');
    if (!model) throw new Error('No model chosen in Image Generation');
    const num = (v, d) => (Number.isFinite(+v) && +v > 0 ? +v : d);
    return {
        1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } },
        2: { class_type: FACE_NODE, inputs: { image: face } },
        3: { class_type: 'IPAdapterUnifiedLoader', inputs: { model: ['1', 0], preset: 'PLUS FACE (portraits)' } },
        4: { class_type: 'IPAdapter', inputs: { model: ['3', 0], ipadapter: ['3', 1], image: ['2', 0], weight: Math.max(0, Math.min(1, +weight || 0.6)), start_at: 0, end_at: 1, weight_type: 'standard' } },
        5: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['1', 1] } },
        6: { class_type: 'CLIPTextEncode', inputs: { text: negative, clip: ['1', 1] } },
        7: { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } },
        8: { class_type: 'KSampler', inputs: { model: ['4', 0], positive: ['5', 0], negative: ['6', 0], latent_image: ['7', 0], seed, steps: Math.round(num(steps, 25)), cfg: num(cfg, 6), sampler_name: sampler || 'dpmpp_2m', scheduler: scheduler || 'karras', denoise: 1 } },
        9: { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['1', 2] } },
        10: { class_type: 'SaveImage', inputs: { filename_prefix: 'ContinuumFace', images: ['9', 0] } },
    };
}
