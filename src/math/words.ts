// Lets people write formulas without knowing LaTeX: plain words and signs become what LaTeX calls them, and a button
// for everything else. □ marks a place that is still to be filled in.
export const GAP = '□';

const FUNCTIONS = 'sin cos tan cot sec csc sinh cosh tanh arcsin arccos arctan log ln exp lim max min sup det gcd deg dim ker arg'.split(' ');
const GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'.split(' ');
/** Plain words, and what is meant by them. */
export const WORDS: Record<string, string> = {
  ...Object.fromEntries([...FUNCTIONS, ...GREEK, 'sum', 'prod', 'int', 'infty', 'approx', 'times', 'div', 'cdot', 'neq', 'leq', 'geq', 'partial', 'nabla', 'forall', 'exists', 'angle', 'degree'].map((w) => [w, `\\${w}`])),
  inf: '\\infty', infinity: '\\infty', integral: '\\int', product: '\\prod', degrees: '\\degree', sqrt: `\\sqrt{${GAP}}`, cbrt: `\\sqrt[3]{${GAP}}`, frac: `\\frac{${GAP}}{${GAP}}`,
};
delete WORDS.deg;
const SIGNS: [string, string][] = [['<=>', '\\Leftrightarrow'], ['<=', '\\le'], ['>=', '\\ge'], ['!=', '\\ne'], ['=>', '\\Rightarrow'], ['->', '\\to'], ['<-', '\\gets'], ['+-', '\\pm'], ['~=', '\\approx'], ['...', '\\dots']];

/** Inside \text{…}, \ce{…} and the like, words are only words. */
function plain(before: string): boolean {
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    if (before[i - 1] === '\\') continue;
    if (before[i] === '}') depth++;
    else if (before[i] === '{' && depth-- === 0) { if (/\\(text\w*|ce|mathrm|mathbf|mathit|operatorname\*?|begin|end|label|tag\*?|textcolor|color|newcommand|def)$/.test(before.slice(0, i))) return true; depth = 0; }
  }
  return false;
}
/** Whether a ")" typed here ends the braces around it, because there is no "(" in them that it could end. */
function endsGroup(before: string): boolean {
  let braces = 0, round = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    const c = before[i];
    if ((c === '}' || c === '{') && before[i - 1] === '\\') continue;
    if (c === '}') braces++;
    else if (c === '{') { if (braces-- === 0) return /([\^_}\]]|\\[a-z]+)$/i.test(before.slice(0, i)); }
    else if (!braces && c === ')') round++;
    else if (!braces && c === '(' && round-- === 0) return false;
  }
  return false;
}
/** After a key was typed: what to put in place of the word or sign that it ended. `at` is where the cursor is, `cursor` where it goes. */
export function meant(text: string, at: number): { from: number; to: number; put: string; cursor?: number } | null {
  const key = text[at - 1], before = text.slice(0, at - 1);
  if (!key || at < 3 || plain(before)) return null;
  // People write sqrt(x), x^(n+1), x^10 and x^-1. LaTeX wants braces for all of these.
  if (key === ')' && text[at] === '}' && endsGroup(before)) return { from: at - 1, to: at, put: '', cursor: at };
  if (key === '(' && /[^\\][\^_]$/.test(before)) return { from: at - 1, to: at, put: `{${GAP}}` };
  if (/\d/.test(key)) {
    const one = /[^\\][\^_]([\d-])$/.exec(before), more = /[^\\][\^_]\{(-\d+|\d{2,})\}$/.exec(before);
    if (one) return { from: at - 2, to: at, put: `{${one[1]}${key}}` };
    if (more) return { from: at - 2, to: at, put: `${key}}` };
  }
  if (!/[a-z\\]/i.test(key)) {
    const w = /(^|[^a-z\\])([a-z]{2,})$/i.exec(before)?.[2], put = w && Object.hasOwn(WORDS, w) ? WORDS[w] : null;
    if (w && put) {
      const from = at - 1 - w.length;
      if (!put.includes(GAP)) return { from, to: at - 1, put };
      return { from, to: at, put: key === '{' ? put.slice(0, put.indexOf(GAP)) : key === '(' || key === ' ' ? put : put + key };
    }
  }
  if (!/[<>=.+~!-]/.test(key)) for (const [s, put] of SIGNS) if (before.endsWith(s) && !/[\\<>=.+~!-]/.test(before[before.length - s.length - 1] ?? '')) return { from: at - 1 - s.length, to: at - 1, put: /[a-z]/i.test(key) ? `${put} ` : put };
  return null;
}

/** Whether something between two dollar signs is a formula, and not an amount of money or a name of a variable. */
export function looksLikeMaths(s: string): boolean {
  if (!s || /^\s|\s$|[$\n]/.test(s) || s.length > 1000) return false;
  if (/\\[a-z]|[\^_]/i.test(s)) return true;
  if (/[-+*/=:;,.<>&(]$/.test(s)) return false; // cut off: "$5-$10", "$HOME/$USER"
  return !/[a-z]{2,}[ ,.]+[a-z]{2,}/i.test(s) && !/^[A-Z_]{3,}/.test(s);
}

export interface Bit { /** Shown on the button. */ show?: string; /** Drawn on the button as a formula. */ draw?: string; name: string; put: string; words?: string }
const sign = (show: string, put: string, name: string, words?: string): Bit => ({ show, put, name, words });
const part = (name: string, put: string, words?: string, draw = put): Bit => ({ draw, put, name, words });
export const GROUPS: { name: string; wide?: boolean; bits: Bit[] }[] = [
  { name: 'Basics', bits: [
    part('Fraction', '\\frac{□}{□}', 'divide over'), part('Power', '□^{□}', 'superscript exponent square'), part('Index', '□_{□}', 'subscript'), part('Square root', '\\sqrt{□}'), part('Other root', '\\sqrt[□]{□}', 'cube nth'),
    part('Brackets that grow', '\\left(□\\right)', 'parentheses'), part('Absolute value', '\\left|□\\right|', 'modulus'), part('Sum', '\\sum_{□}^{□}□', 'sigma series'), part('Product', '\\prod_{□}^{□}□'), part('Integral', '\\int_{□}^{□}□\\,dx', 'area calculus'),
    part('Limit', '\\lim_{□\\to□}□'), part('Derivative', '\\frac{d□}{d□}', 'differentiate calculus'), part('Partial derivative', '\\frac{\\partial□}{\\partial□}'), part('Logarithm', '\\log_{□}□'), part('Choose', '\\binom{□}{□}', 'binomial combinations'),
    part('Matrix', '\\begin{pmatrix}□&□\\\\□&□\\end{pmatrix}', 'table grid vector'), part('Cases', '\\begin{cases}□&□\\\\□&□\\end{cases}', 'piecewise brace if'), part('Vector', '\\vec{□}', 'arrow'), part('Line above', '\\overline{□}', 'mean bar'), part('Hat', '\\hat{□}'),
    { show: 'Text', name: 'Words', put: '\\text{□}', words: 'plain writing' }, { show: 'H₂O', name: 'Chemistry', put: '\\ce{□}', words: 'chemical reaction molecule' }, { show: 'A', name: 'Colour', put: '\\textcolor{red}{□}', words: 'color red blue' }, part('Box', '\\boxed{□}', 'frame answer'), part('Crossed out', '\\cancel{□}', 'strike'),
  ] },
  { name: 'Greek', bits: 'α alpha,β beta,γ gamma,δ delta,ε varepsilon,ζ zeta,η eta,θ theta,κ kappa,λ lambda,μ mu,ν nu,ξ xi,π pi,ρ rho,σ sigma,τ tau,φ varphi,χ chi,ψ psi,ω omega,Γ Gamma,Δ Delta,Θ Theta,Λ Lambda,Π Pi,Σ Sigma,Φ Phi,Ψ Psi,Ω Omega'.split(',').map((x) => { const [c, n] = x.split(' '); return sign(c, `\\${n}`, n.replace('var', '')); }) },
  { name: 'Signs', bits: [
    sign('±', '\\pm', 'Plus or minus'), sign('×', '\\times', 'Times', 'multiply'), sign('÷', '\\div', 'Divided by'), sign('·', '\\cdot', 'Dot', 'multiply times'), sign('≤', '\\le', 'At most', 'less than or equal'), sign('≥', '\\ge', 'At least', 'greater than or equal'), sign('≠', '\\ne', 'Not equal'), sign('≈', '\\approx', 'About', 'approximately'), sign('≡', '\\equiv', 'Identical to', 'congruent'), sign('∝', '\\propto', 'Proportional to'), sign('∞', '\\infty', 'Infinity'), sign('°', '\\degree', 'Degrees'),
    sign('→', '\\to', 'Arrow', 'goes to'), sign('⇒', '\\Rightarrow', 'Therefore', 'implies'), sign('⇔', '\\Leftrightarrow', 'Exactly when', 'iff'), sign('∈', '\\in', 'In', 'element of set'), sign('∉', '\\notin', 'Not in'), sign('⊂', '\\subset', 'Part of', 'subset'), sign('∪', '\\cup', 'Union', 'or'), sign('∩', '\\cap', 'Intersection', 'and'), sign('∅', '\\varnothing', 'Empty set'), sign('∀', '\\forall', 'For all'), sign('∃', '\\exists', 'There is', 'exists'), sign('¬', '\\neg', 'Not'), sign('∧', '\\land', 'And'), sign('∨', '\\lor', 'Or'),
    sign('∂', '\\partial', 'Partial'), sign('∇', '\\nabla', 'Nabla', 'gradient del'), sign('∫', '\\int', 'Integral'), sign('∮', '\\oint', 'Closed integral'), sign('∠', '\\angle', 'Angle'), sign('⊥', '\\perp', 'At right angles', 'perpendicular'), sign('∥', '\\parallel', 'Parallel'), sign('∴', '\\therefore', 'So'), sign('…', '\\dots', 'And so on'), sign('ℝ', '\\mathbb{R}', 'Real numbers'), sign('ℕ', '\\mathbb{N}', 'Natural numbers'), sign('ℤ', '\\mathbb{Z}', 'Whole numbers', 'integers'), sign('ℂ', '\\mathbb{C}', 'Complex numbers'),
  ] },
  { name: 'Ready-made', wide: true, bits: [
    part('Quadratic formula', 'x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}'), part('Pythagoras', 'a^2+b^2=c^2', 'triangle'), part('Circle', 'A=\\pi r^2', 'area'), part('Slope', 'm=\\frac{y_2-y_1}{x_2-x_1}', 'line gradient'), part('Compound interest', 'A=P\\left(1+\\frac{r}{n}\\right)^{nt}', 'money bank'), part('Change in percent', '\\frac{\\text{new}-\\text{old}}{\\text{old}}\\times100\\%', 'growth'),
    part('Average', '\\bar{x}=\\frac{1}{n}\\sum_{i=1}^{n}x_i', 'mean'), part('Standard deviation', '\\sigma=\\sqrt{\\frac{1}{n}\\sum_{i=1}^{n}(x_i-\\mu)^2}', 'statistics'), part('Normal distribution', 'f(x)=\\frac{1}{\\sigma\\sqrt{2\\pi}}e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}', 'gauss bell statistics'), part('Bayes', 'P(A\\mid B)=\\frac{P(B\\mid A)\\,P(A)}{P(B)}', 'probability'),
    part('Derivative', 'f\'(x)=\\lim_{h\\to0}\\frac{f(x+h)-f(x)}{h}', 'definition calculus'), part('By parts', '\\int u\\,dv=uv-\\int v\\,du', 'integral calculus'), part('Euler', 'e^{i\\pi}+1=0', 'identity'), part('Gravity', 'F=G\\frac{m_1m_2}{r^2}', 'newton physics force'), part('Energy', 'E=mc^2', 'einstein mass physics'), part('Burning hydrogen', '\\ce{2H2 + O2 -> 2H2O}', 'water chemistry reaction'),
  ] },
];
const more = 'gamma epsilon iota upsilon phi vartheta varrho gg ll sim simeq cong mid subseteq supset supseteq setminus oplus otimes circ bullet star dagger prime hbar ell Re Im aleph langle rangle lfloor rfloor lceil rceil iint iiint uparrow downarrow leftarrow rightarrow leftrightarrow Leftarrow longrightarrow mapsto because vdots cdots ddots quad sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh log ln exp max min sup det gcd dim ker arg'.split(' ').map((n) => part(n, `\\${n}`));
more.push(...([['mathbf', 'Bold'], ['mathbb', 'Double-struck'], ['mathcal', 'Script'], ['mathfrak', 'Fraktur'], ['mathrm', 'Upright'], ['boldsymbol', 'Bold sign'], ['bar', 'Bar'], ['dot', 'Dot above'], ['ddot', 'Two dots above'], ['tilde', 'Tilde'], ['widehat', 'Wide hat'], ['underline', 'Line below'], ['overrightarrow', 'Arrow above']] as const).map(([c, n]) => part(n, `\\${c}{□}`)), part('Brace below', '\\underbrace{□}_{□}'), part('Brace above', '\\overbrace{□}^{□}'), part('Arrow with words', '\\xrightarrow{□}'), part('Square brackets', '\\begin{bmatrix}□&□\\\\□&□\\end{bmatrix}'), part('Determinant', '\\begin{vmatrix}□&□\\\\□&□\\end{vmatrix}'), part('Lines that line up', '\\begin{aligned}□&=□\\\\&=□\\end{aligned}'));
const ALL = [...GROUPS.flatMap((g) => g.bits), ...more];
/** What starts with, or is about, the command that is being typed, such as "\fr". */
export function suggest(typed: string): Bit[] {
  const q = typed.slice(1).toLowerCase(), starts: Bit[] = [], about: Bit[] = [], seen = new Set<string>();
  for (const b of ALL) {
    const c = /^□?[\^_]?\\(?:begin\{)?([a-z]+)/i.exec(b.put)?.[1] ?? '';
    if (seen.has(b.put) || b.put === typed) continue;
    if (c.startsWith(typed.slice(1))) starts.push(b); else if (c.toLowerCase().startsWith(q) || (q.length > 1 && `${b.name} ${b.words ?? ''}`.toLowerCase().split(' ').some((w) => w.startsWith(q)))) about.push(b); else continue;
    seen.add(b.put);
  }
  return [...starts, ...about].slice(0, 18);
}
