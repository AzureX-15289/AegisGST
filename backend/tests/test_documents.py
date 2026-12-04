import io
import unittest

from PIL import Image

from app.documents import _compress_image


class CompressImageTests(unittest.TestCase):
    def test_png_is_resized_and_reencoded_as_jpeg(self):
        source = io.BytesIO()
        Image.new("RGB", (2400, 1200), color="white").save(source, format="PNG")

        compressed = _compress_image(source.getvalue())

        with Image.open(io.BytesIO(compressed)) as result:
            self.assertEqual(result.format, "JPEG")
            self.assertEqual(result.size, (1920, 960))

    def test_invalid_image_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "valid JPEG or PNG"):
            _compress_image(b"not an image")


if __name__ == "__main__":
    unittest.main()
