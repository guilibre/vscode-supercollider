import test from "node:test";
import assert from "node:assert";
import * as fs from "node:fs";
import * as path from "node:path";
import { tokenize } from "../src/lexer";
import { format } from "../src/formatter";

const dir = path.join(__dirname, "..", "..", "test", "format");
const cases = fs.readdirSync(dir).filter((f) => f.endsWith('.in.scd'));

for (const f of cases) {
    const name = f.replace('.in.scd', '');
    const input = fs.readFileSync(path.join(dir, f), 'utf8');
    const expected = fs.readFileSync(path.join(dir, `${name}.out.scd`), 'utf8');

    test(`${name}: matches expected output`, () => {
        assert.strictEqual(format(input), expected);
    });
    test(`${name}: idempotent`, () => {
        assert.strictEqual(format(expected), expected);
    });
    test(`${name}: keeps line count`, () => {
        assert.strictEqual(format(input).split('\n').length, input.split('\n').length);
    });
    test(`${name}: keeps tokens`, () => {
        const sig = (s: string) => tokenize(s).filter((t) => t.type !== 'ws').map((t) => (t.type === 'lineComment' ? t.text.trimEnd() : t.text));
        assert.deepStrictEqual(sig(format(input)), sig(input));
    });
}

test('lexer is lossless', () => {
    for (const f of cases) {
        const input = fs.readFileSync(path.join(dir, f), 'utf8');
        assert.strictEqual(tokenize(input).map((t) => t.text).join(''), input);
    }
});

test('lexer token types', () => {
    const types = (s: string) => tokenize(s).filter((t) => t.type !== 'ws').map((t) => `${t.type}:${t.text}`);
    assert.deepStrictEqual(types("16rFF 4s 2pi $a $\\n \\sym 'q' ~x freq: _Prim a +.x b 1..2"), [
        'number:16rFF', 'number:4s', 'number:2pi', 'char:$a', 'char:$\\n', 'symbol:\\sym', "symbol:'q'",
        'envvar:~x', 'keyword:freq:', 'primitive:_Prim', 'ident:a', 'op:+.x', 'ident:b', 'number:1', 'dot:..', 'number:2',
    ]);
    assert.deepStrictEqual(types('/* a /* b */ c */ x'), ['blockComment:/* a /* b */ c */', 'ident:x']);
});

test('tabs and CRLF', () => {
    assert.strictEqual(format('f {\r\nx;\r\n}\r\n', { indent: '\t' }), 'f {\r\n\tx;\r\n}\r\n');
});

test('spacing can be turned off', () => {
    assert.strictEqual(format('a=b+1 ;', { spacing: false }), 'a=b+1 ;');
});
