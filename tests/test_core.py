import unittest
from engine import layout
from server import byte_range


def line(text, x, y):
    return dict(text=text, x=x, y=y, w=0.22, h=0.03)


class LayoutTests(unittest.TestCase):
    def test_columns_stay_separate(self):
        result = layout(
            [
                line("First", 0.1, 0.1),
                line("Second", 0.6, 0.1),
                line("column", 0.1, 0.14),
                line("card", 0.6, 0.14),
            ]
        )
        self.assertEqual([b["text"] for b in result], ["First column", "Second card"])

    def test_code_and_filenames(self):
        for text in [
            "index.js",
            "notes. md",
            "scripts/",
            "const score = 10;",
            "foo/bar",
            "V X V",
        ]:
            with self.subTest(text=text):
                self.assertFalse(layout([line(text, 0.2, 0.3)]))

    def test_fragments(self):
        self.assertEqual(
            layout([line("new", 0, 0.5), line("task", 0.225, 0.5)])[0]["text"],
            "new task",
        )

    def test_heading_separated(self):
        self.assertEqual(
            len(layout([line("A title", 0.1, 0.2), line("Body", 0.1, 0.36)])), 2
        )


class RangeTests(unittest.TestCase):
    def test_open_and_bounded(self):
        self.assertEqual(byte_range(None, 100), (0, 99))
        self.assertEqual(byte_range("bytes=35-", 100), (35, 99))
        self.assertEqual(byte_range("bytes=1-20", 100), (1, 20))
        self.assertEqual(byte_range("bytes=-15", 100), (85, 99))
        self.assertEqual(byte_range("bytes=80-123", 100), (80, 99))

    def test_invalid(self):
        for header in [
            "bytes=-",
            "bytes=-0",
            "bytes=50-10",
            "bytes=100-",
            "bytes=1-2,5-7",
        ]:
            with self.assertRaises(ValueError):
                byte_range(header, 100)


class SubtitleTests(unittest.TestCase):
    def test_only_srt_and_no_symlinks(self):
        from server import subtitle_files
        from tempfile import TemporaryDirectory
        from pathlib import Path

        with TemporaryDirectory() as d:
            folder = Path(d)
            movie = folder / "slide.v1.mp4"
            sub = movie.with_suffix(".zh.srt")
            sub.touch()
            library = folder / "library"
            library.mkdir()
            shared = library / "another.zh.srt"
            shared.touch()
            (library / "notes.txt").touch()
            (library / "alias.srt").symlink_to(sub)
            self.assertEqual(
                set(subtitle_files(movie, library).values()), {sub, shared}
            )
            self.assertEqual(subtitle_files(None, library / "missing"), {})
