// Pot evaluates this file and calls recognize(base64, language, options).
const executable = 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe';
const profiles = {
    europe: 'Latin+Cyrillic',
    east: 'chi_sim+chi_tra+jpn+kor',
    south: 'hin+heb+ara+ell+fas',
    asia: 'tha+khm+tam+ben',
};

function languageCodes(language, config) {
    const profile = config.profile || 'auto';
    if (language === 'auto' && profile === 'auto') return profiles.europe;
    const codes = language !== 'auto' ? language
        : profile === 'custom' ? (config.languages || 'eng+ukr+lit').trim()
        : profiles[profile];
    const parts = typeof codes === 'string' ? codes.split('+') : [];
    if (!parts.length || parts.length > 10 || parts.some(code => !/^(Latin|Cyrillic|[a-z]{3}(_[a-z]{3})?)$/.test(code))) {
        throw new Error('Use up to 10 Tesseract codes separated by +, for example eng+ukr+lit.');
    }
    return [...new Set(parts)].join('+');
}

// Tesseract 5 writes TSV first, then its formatted text to the same stdout.
// Keep the original text so RTL, punctuation and CJK spacing survive intact.
function parseOutput(stdout) {
    const lines = stdout.replace(/\r/g, '').split('\n');
    if (!lines[0].startsWith('level\tpage_num\t')) {
        throw new Error('Unexpected OCR output. Tesseract 5 with TSV support is required.');
    }
    let sum = 0, count = 0, i = 1;
    for (; i < lines.length; i++) {
        const fields = lines[i].split('\t');
        if (fields.length < 12 || !/^[1-5]$/.test(fields[0])) break;
        const confidence = Number(fields[10]);
        if (fields[0] === '5' && confidence >= 0 && fields[11].trim()) {
            sum += confidence;
            count++;
        }
    }
    const text = lines.slice(i).join('\n').trim();
    return { text, score: count && text ? sum / count : 0 };
}

async function recognize(base64, language, { config = {}, utils }) {
    if (utils.osType !== 'Windows_NT') throw new Error('Tesseract Fast requires Windows.');
    if (!base64) throw new Error('Capture a screen region first.');
    const image = utils.cacheDir.replace(/[\\/]+$/, '') + '\\pot_screenshot_cut.png';
    const layout = String(config.layout || '6');
    if (!['3', '6', '7', '11'].includes(layout)) throw new Error('Invalid page layout.');
    const codes = languageCodes(language, config);
    const auto = language === 'auto' && (!config.profile || config.profile === 'auto');

    async function read(langs, psm = layout) {
        const result = await utils.run(executable, [
            image, 'stdout', '--tessdata-dir', 'tessdata', '-l', langs, '--psm', psm,
            '-c', 'tessedit_create_tsv=1', '-c', 'tessedit_create_txt=1',
        ]);
        if (result.status !== 0 || /Failed loading language|Error opening data file/i.test(result.stderr)) {
            throw new Error('Tesseract failed for ' + langs + '. Check the installed language packs and screenshot.');
        }
        return parseOutput(result.stdout);
    }

    let best = await read(codes);
    if (!best.text && layout === '6') best = await read(codes, '11');
    if (auto && best.score < 72) {
        // OSD often guesses wrong on short snippets. Use it to prioritize a
        // second pass, never to override high-confidence mixed text.
        const osd = await utils.run(executable, [
            image, 'stdout', '-l', 'osd', '--psm', '0', '-c', 'min_characters_to_try=15',
        ]).catch(() => null);
        const script = osd?.stdout?.match(/^Script: (\w+)/m)?.[1];
        const order = /^(Thai|Khmer|Tamil|Bengali)$/.test(script) ? ['asia', 'south', 'east']
            : /^(Arabic|Hebrew|Devanagari|Greek)$/.test(script) ? ['south', 'east', 'asia']
            : ['east', 'south', 'asia'];
        for (const profile of order) {
            const candidate = await read(profiles[profile]);
            if (candidate.score >= 72 && candidate.score >= best.score + 8) {
                best = candidate;
                break;
            }
        }
    }
    if (!best.text) throw new Error('No text found. Try a larger selection or another OCR language.');
    // Both Pot OCR entry points share a file. Discard a result if another
    // screen capture replaced the input while Tesseract was running.
    const bytes = await utils.readBinaryFile(image);
    const expected = atob(base64);
    if (bytes.length !== expected.length || bytes.some((b, i) => b !== expected.charCodeAt(i))) {
        throw new Error('The screenshot changed. Please run OCR again.');
    }
    return best.text;
}
