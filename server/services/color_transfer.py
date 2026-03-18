"""LAB color space color transfer for matching GAN images to capture lighting."""
import numpy as np
from PIL import Image


def lab_color_transfer(source: np.ndarray, target: np.ndarray) -> np.ndarray:
    """
    Transfer color statistics from target to source using LAB color space.
    Both inputs should be RGB uint8 numpy arrays.
    """
    try:
        import cv2
        src_lab = cv2.cvtColor(source, cv2.COLOR_RGB2LAB).astype(np.float32)
        tgt_lab = cv2.cvtColor(target, cv2.COLOR_RGB2LAB).astype(np.float32)
    except ImportError:
        # Fallback: approximate LAB conversion
        src_lab = _approximate_rgb_to_lab(source)
        tgt_lab = _approximate_rgb_to_lab(target)

    # Compute statistics for each channel
    for ch in range(3):
        src_mean, src_std = src_lab[:, :, ch].mean(), src_lab[:, :, ch].std()
        tgt_mean, tgt_std = tgt_lab[:, :, ch].mean(), tgt_lab[:, :, ch].std()

        if src_std < 1e-6:
            src_std = 1.0

        # Transfer: normalize source, scale to target stats
        src_lab[:, :, ch] = (src_lab[:, :, ch] - src_mean) * (tgt_std / src_std) + tgt_mean

    # Clip and convert back
    src_lab = np.clip(src_lab, 0, 255)

    try:
        import cv2
        result = cv2.cvtColor(src_lab.astype(np.uint8), cv2.COLOR_LAB2RGB)
    except ImportError:
        result = _approximate_lab_to_rgb(src_lab)

    return result


def compute_color_stats(image: np.ndarray) -> dict:
    """Compute LAB color statistics for an image."""
    try:
        import cv2
        lab = cv2.cvtColor(image, cv2.COLOR_RGB2LAB).astype(np.float32)
    except ImportError:
        lab = _approximate_rgb_to_lab(image)

    stats = {}
    for ch, name in enumerate(["L", "A", "B"]):
        stats[f"{name}_mean"] = float(lab[:, :, ch].mean())
        stats[f"{name}_std"] = float(lab[:, :, ch].std())
    return stats


def _approximate_rgb_to_lab(rgb: np.ndarray) -> np.ndarray:
    """Very rough RGB -> LAB approximation for when OpenCV is not available."""
    f = rgb.astype(np.float32) / 255.0
    L = 0.2126 * f[:, :, 0] + 0.7152 * f[:, :, 1] + 0.0722 * f[:, :, 2]
    a = f[:, :, 0] - f[:, :, 1]
    b = (f[:, :, 0] + f[:, :, 1]) / 2 - f[:, :, 2]
    lab = np.stack([L * 100, a * 128 + 128, b * 128 + 128], axis=2)
    return lab


def _approximate_lab_to_rgb(lab: np.ndarray) -> np.ndarray:
    """Very rough LAB -> RGB approximation."""
    L = lab[:, :, 0] / 100.0
    a = (lab[:, :, 1] - 128) / 128.0
    b = (lab[:, :, 2] - 128) / 128.0
    r = np.clip((L + a) * 255, 0, 255)
    g = np.clip((L - a) * 255, 0, 255)
    bl = np.clip((L - b + (L + a) / 2) * 255 / 2, 0, 255)
    return np.stack([r, g, bl], axis=2).astype(np.uint8)
