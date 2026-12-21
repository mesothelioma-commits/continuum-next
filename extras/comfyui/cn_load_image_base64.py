import base64, io
import numpy as np, torch
from PIL import Image, ImageOps

class CNLoadImageBase64:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"image": ("STRING", {"multiline": False})}}
    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "load"
    CATEGORY = "image"

    def load(self, image):
        data = base64.b64decode(image.split(",")[-1])
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
        arr = np.array(img).astype(np.float32) / 255.0
        return (torch.from_numpy(arr)[None,],)

NODE_CLASS_MAPPINGS = {"CN_LoadImageBase64": CNLoadImageBase64}
