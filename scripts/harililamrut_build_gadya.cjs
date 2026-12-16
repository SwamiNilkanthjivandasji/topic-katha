const { readFileSync, writeFileSync } = require('node:fs');
const assert = require('node:assert/strict');

const [sourcePath, specPath, outputPath, vachnamrutPath] = process.argv.slice(2);
assert(sourcePath && specPath && outputPath,
    'Usage: node harililamrut_build_gadya.cjs source.md spec.txt output.md [vachnamrut.txt]');

const source = readFileSync(sourcePath, 'utf8');
const eol = source.includes('\r\n') ? '\r\n' : '\n';
const blank = eol + eol;
const spec = readFileSync(specPath, 'utf8').trimEnd();
const sections = new Map();
for (const section of spec.split(/^## /mu).slice(1)) {
    const lineEnd = section.indexOf('\n');
    assert(lineEnd !== -1, `Missing spec section body: ${section}`);
    const name = section.slice(0, lineEnd).trimEnd();
    assert(!sections.has(name), `Duplicate spec section: ${name}`);
    sections.set(name, section.slice(lineEnd + 1).trim());
}
for (const name of ['પરિચય', 'ગદ્ય', 'દેખાતી કડીઓ', 'સાર']) {
    assert(sections.get(name), `Missing spec section: ${name}`);
}

const prose = new Map();
for (const line of sections.get('ગદ્ય').split(/\r?\n/u)) {
    const match = line.match(/^([૦-૯]+[a-z]*)\|(.+)$/u);
    assert(match && !prose.has(match[1]), `Invalid or duplicate prose entry: ${line}`);
    prose.set(match[1], match[2]);
}

const selected = new Set(sections.get('દેખાતી કડીઓ').split(/\s+/u));
const headings = new Map();
const callouts = new Map();
for (const [name, content] of sections) {
    if (name.startsWith('મથાળું ')) {
        assert(!content.includes('\n'), `Multiline heading: ${name}`);
        headings.set(name.slice('મથાળું '.length), content);
    }
    if (!name.startsWith('બોક્સ ')) continue;
    const number = name.slice('બોક્સ '.length);
    const lines = content.split(/\r?\n/u);
    assert(/^:::(?:દૃષ્ટાંત|વચનામૃત|કવિ|ચરિત્ર|સંશોધન|હાસ્ય) /u.test(lines[0]),
        `Invalid callout for verse ${number}`);
    assert.equal(lines.pop(), ':::', `Open callout for verse ${number}`);
    if (lines[0].startsWith(':::વચનામૃત ')) {
        assert(vachnamrutPath, 'Vachnamrut source is required');
        const quote = lines[1].match(/^> (.+) — \(.+\)$/u);
        assert(quote && readFileSync(vachnamrutPath, 'utf8').includes(quote[1]),
            `Vachnamrut quote could not be verified for verse ${number}`);
    }
    callouts.set(number, content.replace(/\r?\n/gu, eol));
}

function quoteBlocks(markdown) {
    return [...markdown.matchAll(/^> [^\r\n]*(?:\r?\n> [^\r\n]*)*/gmu)]
        .map(match => match[0]);
}

const songLabel = /^> (?:(?:ઇચ્છારામભાઈનો વિલાપ[ \t]*\r?\n> )?પદ\s*[-–]\s*[૦-૯0-9]+|ભક્તિમાતાનો વિલાપ|રામપ્રતાપભાઈકૃત વિલાપ|(?:પીપલાણાના|જેતપુરના) મહિમાની ગરબી|कलशप्रबंध[ \t]*\r?\n> Image)[ \t]*$/u;
const originalQuotes = quoteBlocks(source);
const originalVerses = originalQuotes.filter(block => !songLabel.test(block));
assert(originalVerses.length, 'No verses found');
const used = new Set();
const writtenProse = [];
let hasHeading = false;
let hasColophon = false;
const blocks = source.split(blank);
const verseKeys = new Map();
const keyCounts = new Map();
let previousNumber = '૦';
for (const [index, block] of blocks.entries()) {
    if (!block.startsWith('> ') || songLabel.test(block)) continue;
    const printed = block.match(/[\s॰]([૦-૯]+)[ \t]*$/u)?.[1];
    if (printed) previousNumber = printed;
    const occurrence = (keyCounts.get(previousNumber) || 0) + 1;
    keyCounts.set(previousNumber, occurrence);
    assert(occurrence <= 26, `Too many segments with verse number ${previousNumber}`);
    const suffix = occurrence === 1 && printed ? '' : String.fromCharCode(96 + occurrence);
    verseKeys.set(index, previousNumber + suffix);
}
const headingPositions = new Map();
for (const [index, block] of blocks.entries()) {
    const number = verseKeys.get(index);
    if (headings.has(number)) {
        let start = index;
        while (songLabel.test(blocks[start - 1] || '') || /^>>[^\r\n]+>>$/u.test(blocks[start - 1] || '')) {
            start -= 1;
        }
        headingPositions.set(start, '### ' + headings.get(number));
    }
}
function addProse(block, index) {
    if (block.startsWith('### વિશ્રામ ')) {
        assert(!hasHeading, 'Multiple Vishram headings');
        hasHeading = true;
        return block + blank + sections.get('પરિચય').replace(/\r?\n/gu, eol);
    }
    if (/^ઇતિ\s*શ્રી/u.test(block)) {
        assert(!hasColophon, 'Multiple colophons');
        hasColophon = true;
        return '**સાર:**' + blank + sections.get('સાર').replace(/\r?\n/gu, eol) + blank + block;
    }
    if (!block.startsWith('> ') || songLabel.test(block)) return block;

    const number = verseKeys.get(index);
    assert(!used.has(number) && prose.has(number), `Duplicate verse or missing prose: ${number}`);
    used.add(number);
    writtenProse.push(prose.get(number));
    const verse = selected.has(number) ? block : [':::પદ્ય', block, ':::'].join(eol);
    const parts = [verse, prose.get(number)];
    if (callouts.has(number)) parts.push(callouts.get(number));
    return parts.join(blank);
}
const output = blocks.map((block, index) => {
    const rendered = addProse(block, index);
    return headingPositions.has(index) ? headingPositions.get(index) + blank + rendered : rendered;
}).join(blank);

assert(hasHeading && hasColophon, 'Vishram heading or colophon is missing');
assert.deepEqual([...used], [...prose.keys()], 'Verse and prose entries differ in number or order');
assert.equal(used.size, originalVerses.length);
for (const number of [...selected, ...headings.keys(), ...callouts.keys()]) {
    assert(used.has(number), `Unknown selected verse or callout location: ${number}`);
}
const originalQuoteTexts = new Set(originalQuotes);
const renderedQuotes = quoteBlocks(output).filter(block => originalQuoteTexts.has(block));
assert.deepEqual(renderedQuotes, originalQuotes, 'Verse text or song label changed');
assert.deepEqual(output.match(/^>>[^\r\n]+>>$/gmu), source.match(/^>>[^\r\n]+>>$/gmu), 'Metre labels changed');
assert(writtenProse.every(paragraph => output.includes(blank + paragraph + blank)), 'Prose paragraph missing');
assert.equal((output.match(/^:::[^\r\n]+/gmu) || []).length,
    (output.match(/^:::$/gmu) || []).length, 'An output block is unbalanced');
writeFileSync(outputPath, output, { encoding: 'utf8', flag: 'wx' });
console.log(`Verified ${used.size} verses, ${selected.size} visible, ${callouts.size} callouts`);
