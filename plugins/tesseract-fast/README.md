# Tesseract Fast for Pot on Windows

This optional OCR plugin runs the installed Tesseract 5 process on the selected screen region. It works with the existing Pot Bl0ck 3.0.7-bl0ck.8 plugin API. The built-in Tesseract.js and Windows OCR services remain available.

## Install

1. Install Tesseract 5 at `C:\Program Files\Tesseract-OCR\tesseract.exe`. Include the standard `osd` data for script detection.
2. Open Pot once, then quit it from the tray before setup.
3. From the repository root, run the following with Python 3.10 or later.

```powershell
python plugins/tesseract-fast/install.py --activate
```

4. Start Pot. Use your existing OCR shortcut, select a region and check that the service shows **Tesseract Fast** with **Auto Detect** selected.

The installer verifies SHA-256 for each pack. It uses [tessdata_fast 4.1.0](https://github.com/tesseract-ocr/tessdata_fast/tree/4.1.0) via jsDelivr and [Debian's Tesseract language packages](https://deb.debian.org/debian/pool/main/t/tesseract-lang/) for the two larger script models. About 151 MB remains in the Pot profile. Use `--cache PATH` to reuse verified local traineddata files. Python is only needed for installation.

Omit `--activate` to install without changing the OCR list. Add the plugin from Pot's recognition service settings. To switch back, move your previous provider to the top. To uninstall, remove the service from the list, quit Pot and delete only `%APPDATA%\com.pot-app.desktop\plugins\recognize\plugin.bl0ck.tesseract-fast`.

## Recognition

- **Multilingual** reads Latin and Cyrillic together, including mixed Ukrainian, English, Russian, Lithuanian and Polish. When mean word confidence drops below 72, the plugin uses an optional script hint and tests other groups. It accepts a second result with confidence of at least 72 and an improvement of at least 8 points. These are heuristics. Short labels and mixtures of unrelated scripts can still be misread.
- **Latin + Cyrillic** skips additional language groups. Other presets select East Asian, Middle Eastern / Indian / Greek, or Thai / Khmer / Tamil / Bengali packs directly.
- **Custom languages** accepts up to ten installed model names joined with `+`, such as `eng+ukr+lit`. See [models.json](models.json) for installed names. Additional compatible files can go in the plugin's `tessdata` folder. Choose a language in the OCR window to override the Auto preset.
- **Page layout** defaults to a text block with a sparse-text retry on empty results. Single line, scattered text and automatic layout are available in settings.

OCR runs locally on demand. The plugin reads Pot's cached screenshot, checks it against the captured image and returns text. It never calls a cloud OCR service. Selecting a different provider or enabling Pot's separate auto-translate feature can send the image or recognized text to those providers. Turn off auto-translate if you want to keep text local.

## Tests

Run `node --test plugins/tesseract-fast/test.mjs` with Node 18 or later. To check the native integration, capture a mixed-language paragraph, switch to a single language, then switch back to Auto and capture another script. Verify that the result changes, multiline text is preserved and no Tesseract process remains after recognition.
