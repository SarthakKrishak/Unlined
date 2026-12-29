import { describe, expect, it } from 'vitest';
import { bare, convert, prepare, rowsOf, type Maths } from '../src/math/tex.ts';
import { GAP, looksLikeMaths, meant } from '../src/math/words.ts';

const draw = (s: string, display = true) => { const r = convert(s, display); if ('error' in r) throw new Error(`${s}: ${r.error}`); return r as Maths; };
const fails = (s: string) => { const r = convert(s, true); return 'error' in r ? r.error : null; };
/** The area an outline covers, from its points. */
function area(m: Maths) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const s of m.shapes) { const n = s.d.match(/-?\d+(?:\.\d+)?/g)!.map(Number); for (let i = 0; i < n.length; i += 2) { x0 = Math.min(x0, n[i]); x1 = Math.max(x1, n[i]); y0 = Math.min(y0, n[i + 1]); y1 = Math.max(y1, n[i + 1]); } }
  return { x0, x1, y0, y1 };
}

describe('drawing formulas', () => {
  it('draws what people write in class, at work and in papers, inside the size it reports', () => {
    for (const s of ['x', 'a^2+b^2=c^2', 'x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}', '\\int_0^\\infty e^{-x^2}\\,dx=\\frac{\\sqrt{\\pi}}{2}', '\\sum_{n=1}^{\\infty}\\frac{1}{n^2}=\\frac{\\pi^2}{6}', '\\lim_{x\\to 0}\\frac{\\sin x}{x}=1',
      '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', '\\begin{bmatrix}1&2&3\\\\4&5&6\\\\7&8&9\\end{bmatrix}', 'f(x)=\\begin{cases}x&x>0\\\\-x&\\text{otherwise}\\end{cases}', '\\begin{align}a&=b+c\\\\&=d\\end{align}', '\\ce{2H2 + O2 -> 2H2O}', '\\ce{SO4^2-}',
      '\\left(\\frac{\\frac{a}{b}}{\\frac{c}{d}}\\right)', '\\overbrace{a+b+c}^{n}', '\\underbrace{x+y+z+a+b+c+d}_{\\text{long}}', '\\vec{F}=m\\vec{a}', '\\hat{x}\\bar{y}\\dot{z}\\ddot{w}\\tilde{q}', '\\mathbb{R}\\mathcal{L}\\mathfrak{g}\\mathbf{v}\\mathrm{d}\\boldsymbol{\\beta}', '\\nabla\\times\\vec{E}=-\\frac{\\partial\\vec{B}}{\\partial t}',
      '\\binom{n}{k}', '\\sqrt[3]{x}', '\\cancel{x}+\\boxed{y}', '37\\,\\degree', '\\textcolor{red}{x}+y', '\\xrightarrow{\\text{heat}}', 'P(A\\mid B)=\\frac{P(B\\mid A)P(A)}{P(B)}', '\\iint_D\\oint_C', '\\langle\\psi|\\phi\\rangle', '\\bra{a}\\ket{b}', '\\nicefrac{1}{2}', '\\coloneqq', '\\operatorname{arg\\,max}_x', '\\left\\{\\begin{array}{l}x\\\\y\\\\z\\\\w\\\\v\\end{array}\\right.', '\\left\\lfloor\\frac{x}{2}\\right\\rfloor']) {
      const m = draw(s), a = area(m);
      expect(m.w, s).toBeGreaterThan(100); expect(m.up + m.down, s).toBeGreaterThan(300);
      expect(m.shapes.length, s).toBeGreaterThan(0);
      expect(m.shapes.map((x) => x.d).join(''), s).not.toMatch(/NaN|undefined|Infinity/);
      expect(a.x0, s).toBeGreaterThan(-260); expect(a.x1, s).toBeLessThan(m.w + 260); expect(a.y0, s).toBeGreaterThan(-m.up - 130); expect(a.y1, s).toBeLessThan(m.down + 130);
    }
  });
  it('makes one outline of a formula in one colour', () => {
    expect(draw('x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}').shapes).toHaveLength(1);
    expect(draw('\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}').shapes).toHaveLength(1);
  });
  it('is smaller in a line of text than on a line of its own', () => {
    const s = '\\sum_{i=1}^n\\frac{1}{i}', a = draw(s, false), b = draw(s, true);
    expect(a.up + a.down).toBeLessThan(b.up + b.down);
  });
  it('keeps other alphabets as letters', () => {
    const m = draw('\\text{क्षेत्रफल}=\\pi r^2');
    expect(m.letters).toHaveLength(1); expect(m.letters[0].s).toBe('क्षेत्रफल'); expect(m.letters[0].w).toBeGreaterThan(500);
    expect(area(m).x1).toBeLessThan(m.w + 100);
  });
  it('gives the colour a formula sets, and nothing that is not a colour', () => {
    expect(draw('\\textcolor{red}{x}+y').shapes.map((s) => s.c)).toEqual(['red', undefined]);
    for (const c of ['"/><script>alert(1)</script>', 'url(#a)', 'red;x:y', 'javascript:alert(1)']) { const r = convert(`\\color{${c}}{x}`, true); if ('shapes' in r) for (const s of r.shapes) expect(s.c ?? 'none').toMatch(/^[a-z]+$/); }
  });
  it('numbers an equation where it is asked to', () => { expect(draw('E=mc^2\\tag{1}').w).toBeGreaterThan(draw('E=mc^2').w + 1500); expect(draw('E=mc^2\\label{a}').w).toBe(draw('E=mc^2\\label{a}').w); });
});

describe('what people type', () => {
  it('says in plain words what is wrong', () => {
    expect(fails('\\frac{a')).toMatch(/closing } is missing/); expect(fails('a}')).toMatch(/one } too many/); expect(fails('\\fo x')).toBe('There is no command \\fo');
    expect(fails('\\frac{a}')).toMatch(/\\frac needs something/); expect(fails('x^')).toMatch(/after \^ or _/); expect(fails('x^2^3')).toMatch(/Two powers/); expect(fails('a & b')).toMatch(/table/); expect(fails('\\left( x')).toMatch(/no \\right/);
    expect(fails('x'.repeat(10_001))).toMatch(/too long/);
  });
  it('goes on working after a mistake', () => { fails('\\frac{'); expect(draw('x+1').w).toBeGreaterThan(1000); });
  it('takes off the marks that surround maths elsewhere', () => { for (const s of ['$x^2$', '$$x^2$$', '\\(x^2\\)', '\\[x^2\\]', '  x^2 ', '$$\nx^2\n$$']) expect(bare(s)).toBe('x^2'); expect(bare('$a$ and $b$')).toBe('$a$ and $b$'); });
  it('reads a percent sign after a number as percent', () => { expect(draw('20% of x').w).toBeGreaterThan(draw('20 of x').w); expect(prepare('50\\%', 'center')).toBe('50\\%'); });
  it('reads the small raised and lowered digits of a keyboard', () => { expect(draw('x²+y₁').w).toBe(draw('x^{2}+y_{1}').w); });
  it('writes each typed line on a line of its own', () => {
    expect(rowsOf('a\nb')).toEqual(['a', 'b']); expect(rowsOf('a\\\\b')).toEqual(['a', 'b']); expect(rowsOf('a\\\\[4pt]b')).toEqual(['a', 'b']); expect(rowsOf('\\begin{pmatrix}\na&b\\\\\nc&d\n\\end{pmatrix}')).toHaveLength(1); expect(rowsOf('\\frac{a\nb}{c}')).toHaveLength(1);
    const one = draw('x=1'), two = draw('x=1\ny=2'); expect(two.up + two.down).toBeGreaterThan((one.up + one.down) * 1.8);
    expect(draw('x&=1\ny+z&=2').w).toBeGreaterThan(one.w);
    expect(prepare('a\nb', 'left')).toContain('&a');
  });
});

describe('formulas do not get in each other’s way', () => {
  it('keeps what one defines away from the next', () => {
    expect(draw('\\newcommand{\\half}{\\frac12}\\half+\\half').w).toBeGreaterThan(500);
    expect(fails('\\half')).toBe('There is no command \\half');
    expect(draw('\\def\\x{y}\\x').w).toBeGreaterThan(100); expect(fails('\\x')).toBe('There is no command \\x');
  });
  it('stops one that goes round in circles', () => { const t = performance.now(); expect(fails('\\def\\x{\\x\\x}\\x')).toBeTruthy(); expect(fails('\\newcommand{\\y}{a\\y}\\y')).toBeTruthy(); expect(performance.now() - t).toBeLessThan(5000); });
  it('has no way to reach outside', () => { for (const s of ['\\href{javascript:alert(1)}{x}', '\\require{html}', '\\style{color:red}{x}', '\\class{a}{x}', '\\includegraphics{x}', '\\unicode{x41}']) expect(fails(s), s).toBeTruthy(); });
});

/** Types letter by letter, as the box to write in does it. */
function typed(keys: string) {
  let text = '', from = 0, to = 0;
  for (const k of keys) {
    text = text.slice(0, from) + k + text.slice(to); from = to = from + 1;
    const m = meant(text, from);
    if (!m) continue;
    const end = from;
    text = text.slice(0, m.from) + m.put + text.slice(m.to);
    const g = m.put.indexOf(GAP);
    if (g >= 0) { from = m.from + g; to = from + 1; } else { from = to = m.cursor ?? end + m.put.length - (m.to - m.from); if (text.startsWith(`{${GAP}`, from)) { from++; to = from + 1; } }
  }
  return text;
}
describe('typing', () => {
  it('understands how people write without LaTeX', () => {
    expect(typed('x = (-b +- sqrt(b^2-4ac))/2a')).toBe('x = (-b \\pm \\sqrt{b^2-4ac})/2a');
    expect(typed('sum_(i=0)^n i^2 ')).toBe('\\sum_{i=0}^n i^2 ');
    expect(typed('x^10+x^-1-x^123 y')).toBe('x^{10}+x^{-1}-x^{123} y');
    expect(typed('sqrt((a+b)c)+1')).toBe('\\sqrt{(a+b)c}+1');
    expect(typed('frac(a+1)b')).toBe('\\frac{a+1}{b}');
    expect(typed('e^(2(x+1))-1')).toBe('e^{2(x+1)}-1');
    expect(typed('a <= pi != 3')).toBe('a \\le \\pi \\ne 3');
    expect(typed('sin (x) + alpha ')).toBe('\\sin (x) + \\alpha ');
  });
  it('leaves LaTeX alone', () => {
    for (const s of ['\\frac{a}{b}', '\\sum_{i=0}^{n} (x_i)', '\\sqrt{x}', '\\left(\\frac{(a)}{b}\\right)', '\\text{if x and pi <= 3}', '\\ce{2H2 + O2 -> 2H2O}', 'f(x) = \\begin{cases} 1 & x > 0 \\\\ 0 \\end{cases}', 'e^{i\\pi}', 'x^{2}3', '\\{(a, b)\\}']) expect(typed(s)).toBe(s);
  });
  it('tells formulas from money', () => {
    for (const s of ['x^2', 'a+b', 'x', '\\alpha', 'E = mc^2', '2']) expect(looksLikeMaths(s), s).toBe(true);
    for (const s of ['5 or ', '5-', 'HOME/', 'five dollars, or', ' x']) expect(looksLikeMaths(s), s).toBe(false);
  });
});
