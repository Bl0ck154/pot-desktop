import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const recognize = eval(source('main.js') + '\nrecognize');
const models = JSON.parse(source('models.json'));
const info = JSON.parse(source('info.json'));
const text = 'Доставка до Šiauliai\nOrder №42';
function output(score, value = text) {
    return {
        status: 0, stderr: '',
        stdout: 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\r\n'
            + '5\t1\t1\t1\t1\t1\t0\t0\t30\t8\t' + score + '\tTest\r\n' + value + '\r\n',
    };
}
function fixture(...responses) {
    const calls = [];
    const utils = {
        osType: 'Windows_NT',
        cacheDir: 'C:\\Users\\Test User\\Cache\\',
        readBinaryFile: async () => Uint8Array.of(1, 2),
        async run(exe, args) {
            assert.equal(exe, 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe');
            assert.equal(args[0], this.cacheDir + 'pot_screenshot_cut.png');
            const langs = args[args.indexOf('-l') + 1];
            if (langs !== 'osd') for (const code of langs.split('+')) assert.ok(models[code]);
            calls.push([langs, args[args.indexOf('--psm') + 1]]);
            assert.ok(responses.length, 'Unexpected extra pass');
            return responses.shift();
        },
    };
    return { calls, utils, run: (config = {}, lang = 'auto') => recognize('AQI=', lang, { config, utils }) };
}

test('mixed script text preserves line breaks and uses one local call', async () => {
    const f = fixture(output(94));
    assert.equal(await f.run(), text);
    assert.deepEqual(f.calls, [['Latin+Cyrillic', '6']]);
});

test('manual languages and profiles have installed packs', async () => {
    for (const lang of Object.values(info.language)) await fixture(output(95)).run({}, lang);
    for (const profile of Object.keys(info.needs[0].options)) await fixture(output(95)).run({ profile });
    const f = fixture(output(95));
    await f.run({ profile: 'custom', languages: 'eng+ukr+eng', layout: '7' });
    assert.deepEqual(f.calls, [['eng+ukr', '7']]);
    await assert.rejects(f.run({ profile: 'custom', languages: '../evil' }), /Tesseract codes/);
});

test('low confidence uses script hint, but a worse guess cannot replace the original', async () => {
    const f = fixture(output(40), { stdout: 'Script: Arabic\n' }, output(93, 'مرحبا'));
    assert.equal(await f.run(), 'مرحبا');
    assert.match(f.calls[2][0], /ara/);
    const g = fixture(output(66), { status: 1 }, output(40), output(33), output(12));
    assert.equal(await g.run(), text);
});

test('blank blocks retry sparse mode and explicit languages bypass detection', async () => {
    const f = fixture(output(0, ''), output(42));
    assert.equal(await f.run({}, 'ukr'), text);
    assert.deepEqual(f.calls, [['ukr', '6'], ['ukr', '11']]);
});

test('missing models, incompatible output and stale screenshots fail visibly', async () => {
    await assert.rejects(fixture({ status: 0, stderr: 'Failed loading language' }).run(), /Tesseract failed/);
    await assert.rejects(fixture({ ...output(92), stdout: 'unexpected' }).run(), /Unexpected OCR/);
    const f = fixture(output(92));
    f.utils.readBinaryFile = async () => Uint8Array.of(2, 1);
    await assert.rejects(f.run(), /screenshot changed/);
});
