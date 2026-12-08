// Safe expression parser/compiler (no eval). Exposes MathSynth.compile(src) -> fn(t).
(function (root) {
  'use strict';
  const fract = x => x - Math.floor(x);
  const FUNCS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
    atan2: Math.atan2, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, abs: Math.abs,
    sqrt: Math.sqrt, cbrt: Math.cbrt, exp: Math.exp, log: Math.log, log2: Math.log2, log10: Math.log10,
    pow: Math.pow, min: Math.min, max: Math.max, floor: Math.floor, ceil: Math.ceil, round: Math.round,
    trunc: Math.trunc, sign: Math.sign, fract: fract,
    mod: (a, b) => a - b * Math.floor(a / b),
    clamp: (x, a, b) => Math.min(b, Math.max(a, x)),
    mix: (a, b, k) => a + (b - a) * k,
    rand: () => Math.random() * 2 - 1,
    // tone(n): angular frequency 2*pi*f of the note n semitones from A4 (440 Hz), so sin(tone(n)*t) plays it
    tone: n => 2 * Math.PI * 440 * Math.pow(2, n / 12),
    saw: x => 2 * fract(x) - 1,
    square: x => (fract(x) < 0.5 ? 1 : -1),
    tri: x => 4 * Math.abs(fract(x) - 0.5) - 1,
  };
  // A function used as a value. Arithmetic on it gives NaN (valueOf) instead of string junk.
  const fnValue = (name, arity, call) => ({ isFn: true, name, arity, call, valueOf: () => NaN });
  // Arguments to user functions are lazy (call-by-need): wrapped in a thunk, evaluated on first use, then cached.
  const thunk = (f, c) => ({ th: true, f, c, v: undefined, done: false });
  const force = x => {
    if (x !== null && typeof x === 'object' && x.th) {
      if (!x.done) { x.v = x.f(x.c); x.done = true; x.f = x.c = null; }
      return x.v;
    }
    return x;
  };
  const builtinValue = name => { const f = FUNCS[name]; return fnValue(name, f.length, (c, a) => f(...a.map(force))); };
  // Recursion is allowed; these limits turn runaway recursion into an error instead of freezing the page.
  const MAX_DEPTH = 100, MAX_CALLS = 2000;
  let depth = 0, calls = 0;
  const guard = (name, run) => {
    if (++calls > MAX_CALLS) throw new Error('Too many calls to ' + name + ' in one sample (limit ' + MAX_CALLS + '): is a base case missing?');
    if (depth >= MAX_DEPTH) throw new Error('Recursion too deep in ' + name + ' (limit ' + MAX_DEPTH + '): is a base case missing?');
    depth++;
    try { return run(); } finally { depth--; }
  };
  const truthy = v => { const n = +v; return n !== 0 && n === n; };
  const CONSTS = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI };

  function tokenize(s) {
    const out = [], re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_]\w*)|(\*\*|&&|\|\||<=|>=|==|!=|[-+*\/%^(),<>&|?:]))/y;
    let i = 0;
    while (i < s.length) {
      if (/^\s*$/.test(s.slice(i))) break;
      re.lastIndex = i;
      const m = re.exec(s);
      if (!m) throw new Error('Unexpected character "' + s.slice(i).trim()[0] + '"');
      i = re.lastIndex;
      if (m[1] !== undefined) out.push({ k: 'num', v: parseFloat(m[1]) });
      else if (m[2] !== undefined) out.push({ k: 'id', v: m[2] });
      else out.push({ k: 'op', v: m[3] === '**' ? '^' : m[3] === '&&' ? '&' : m[3] === '||' ? '|' : m[3] });
    }
    return out;
  }

  // Grammar: ternary > or > and > cmp > add > mul > unary > pow(right assoc) > primary
  // scope: { funcs: {name: {arity, call(ctx,args)}}, vars: {name: node}, params: [names] }
  function compileExpr(src, scope) {
    const toks = tokenize(src);
    if (!toks.length) throw new Error('Empty expression');
    let p = 0;
    const peek = () => toks[p], isOp = v => toks[p] && toks[p].k === 'op' && toks[p].v === v;
    const expect = v => { if (!isOp(v)) throw new Error('Expected "' + v + '"'); p++; };

    // Lazy logic: `a & b` is a ? b : 0 (b only evaluated if a is non-zero);
    // `a | b` is a ? a : b (b only evaluated if a is zero). They return values, not just 0/1.
    // cond ? a : b — lazy, right-associative, lowest precedence
    function ternary() {
      const cond = or();
      if (!isOp('?')) return cond;
      p++; const a = ternary(); expect(':'); const b = ternary();
      return c => (truthy(cond(c)) ? a(c) : b(c));
    }
    function or() {
      let l = and();
      while (isOp('|')) { p++; const a = l, b = and(); l = c => { const x = a(c); return truthy(x) ? x : b(c); }; }
      return l;
    }
    function and() {
      let l = cmp();
      while (isOp('&')) { p++; const a = l, b = cmp(); l = c => (truthy(a(c)) ? b(c) : 0); }
      return l;
    }
    function cmp() {
      let l = add();
      while (toks[p] && toks[p].k === 'op' && ['<', '>', '<=', '>=', '==', '!='].includes(toks[p].v)) {
        const op = toks[p++].v, a = l, b = add();
        const f = { '<': (x, y) => x < y, '>': (x, y) => x > y, '<=': (x, y) => x <= y, '>=': (x, y) => x >= y, '==': (x, y) => x === y, '!=': (x, y) => x !== y }[op];
        l = c => (f(a(c), b(c)) ? 1 : 0);
      }
      return l;
    }
    function add() {
      let l = mul();
      while (isOp('+') || isOp('-')) {
        const op = toks[p++].v, a = l, b = mul();
        l = op === '+' ? c => a(c) + b(c) : c => a(c) - b(c);
      }
      return l;
    }
    function mul() {
      let l = unary();
      while (isOp('*') || isOp('/') || isOp('%')) {
        const op = toks[p++].v, a = l, b = unary();
        l = op === '*' ? c => a(c) * b(c) : op === '/' ? c => a(c) / b(c) : c => { const x = a(c), y = b(c); return x - y * Math.floor(x / y); };
      }
      return l;
    }
    function unary() {
      if (isOp('-')) { p++; const a = unary(); return c => -a(c); }
      if (isOp('+')) { p++; return unary(); }
      return pow();
    }
    function pow() {
      const base = primary();
      if (isOp('^')) { p++; const e = unary(); return c => Math.pow(base(c), e(c)); }
      return base;
    }
    function primary() {
      const t = peek();
      if (!t) throw new Error('Unexpected end of expression');
      p++;
      if (t.k === 'num') { const v = t.v; return () => v; }
      if (t.k === 'op' && t.v === '(') { const e = ternary(); expect(')'); return e; }
      if (t.k === 'id') {
        const pIdx = scope.params.indexOf(t.v);
        if (isOp('(') && (pIdx >= 0 || scope.vars[t.v])) {
          // calling a variable that holds a function
          p++;
          const args = [];
          if (!isOp(')')) { do { args.push(ternary()); } while (isOp(',') && p++); }
          expect(')');
          const getF = pIdx >= 0 ? c => force(c.l[pIdx]) : (ent => { if (scope.uses) scope.uses.add(t.v); return c => ent.node(c); })(scope.vars[t.v]);
          const name = t.v;
          return c => {
            const f = getF(c);
            if (!f || !f.isFn) throw new Error('"' + name + '" is not a function');
            if (args.length < f.arity) throw new Error(name + '() needs ' + f.arity + ' argument(s)');
            return f.call(c, args.map(a => thunk(a, c)));
          };
        }
        if (isOp('(')) {
          const uf = scope.funcs[t.v], fn = uf ? null : FUNCS[t.v];
          if (!uf && !fn) {
            const mine = Object.keys(scope.funcs);
            const near = mine.find(n => n.toLowerCase() === t.v.toLowerCase());
            throw new Error('Unknown function "' + t.v + '"' + (near ? ' (did you mean "' + near + '"?)' : mine.length ? ' (your functions: ' + mine.join(', ') + ')' : ''));
          }
          p++;
          const args = [];
          if (!isOp(')')) { do { args.push(ternary()); } while (isOp(',') && p++); }
          expect(')');
          if (uf) {
            if (scope.uses) scope.uses.add(t.v);
            if (args.length !== uf.arity) throw new Error(t.v + '() takes ' + uf.arity + ' argument(s), got ' + args.length);
            return c => uf.call(c, args.map(a => thunk(a, c)));
          }
          if (fn.length && args.length < fn.length) throw new Error(t.v + '() needs ' + fn.length + ' argument(s)');
          switch (args.length) {
            case 0: return () => fn();
            case 1: { const [a] = args; return c => fn(a(c)); }
            case 2: { const [a, b] = args; return c => fn(a(c), b(c)); }
            default: return c => fn(...args.map(a => a(c)));
          }
        }
        if (pIdx >= 0) return c => force(c.l[pIdx]);
        if (scope.vars[t.v]) { const ent = scope.vars[t.v]; if (scope.uses) scope.uses.add(t.v); return c => ent.node(c); }
        if (t.v === 't') return c => c.t;
        if (t.v === 'sr') return c => c.sr;
        if (t.v === 'd') return c => c.d;
        if (t.v === 'n') return c => c.n;
        if (t.v === 'bpm') return c => c.bpm;
        if (t.v === 'spb') return c => 60 / c.bpm;
        if (t.v in CONSTS) { const v = CONSTS[t.v]; return () => v; }
        if (scope.funcs[t.v]) {
          const uf = scope.funcs[t.v]; if (scope.uses) scope.uses.add(t.v);
          const val = fnValue(t.v, uf.arity, (c, a) => uf.call(c, a));
          return () => val;
        }
        if (FUNCS[t.v]) { const val = builtinValue(t.v); return () => val; }
        throw new Error('Unknown variable "' + t.v + '"');
      }
      throw new Error('Unexpected "' + t.v + '"');
    }

    const ast = ternary();
    if (p < toks.length) throw new Error('Unexpected "' + toks[p].v + '"');
    return ast; // takes ctx {t, sr, d, l}
  }

  // Parameters may shadow n and bpm (so older functions like note(n) keep working); other names are reserved.
  const SHADOWABLE = new Set(['n', 'bpm', 'spb', 'tone']);
  const RESERVED_PARAM = new Set(['t', 'sr', 'd', ...Object.keys(CONSTS), ...Object.keys(FUNCS)].filter(k => !SHADOWABLE.has(k)));
  const RESERVED = new Set([...RESERVED_PARAM, ...SHADOWABLE]);
  const DEF = /^([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?\s*=(?!=)\s*([\s\S]*)$/;

  // Program: statements separated by newlines or ';'. '#' starts a comment.
  //   name(a, b) = expr   defines a function     name = expr   defines a named value
  // The last plain expression is the sound. Definitions may use each other in any order,
  // but not in a circle.
  function compile(program) {
    const scope = { funcs: {}, vars: {}, params: [] };
    const stmts = program.split('\n').map(l => l.replace(/#.*/, '')).join(';').split(';')
      .map(s => s.trim()).filter(Boolean);
    const defs = [];
    let mainSrc = null;
    // pass 1: register every name
    for (const st of stmts) {
      if (mainSrc !== null) throw new Error('Put the final expression last (found extra statement after it)');
      const m = DEF.exec(st);
      if (!m) { mainSrc = st; continue; }
      const name = m[1];
      if (RESERVED.has(name)) throw new Error('"' + name + '" is a built-in name');
      if (scope.funcs[name] || scope.vars[name]) throw new Error('"' + name + '" is already defined');
      let params = [];
      if (m[2] !== undefined) {
        params = m[2].split(',').map(x => x.trim()).filter(x => x !== '' || m[2].trim() !== '');
        const seen = new Set();
        for (const q of params) {
          if (!/^[A-Za-z_]\w*$/.test(q)) throw new Error('Bad parameter name in ' + name + '()');
          if (RESERVED_PARAM.has(q) || seen.has(q)) throw new Error('Bad parameter "' + q + '" in ' + name + '()');
          seen.add(q);
        }
        scope.funcs[name] = { arity: params.length, call: null };
      } else {
        scope.vars[name] = { node: null };
      }
      defs.push({ name, isFn: m[2] !== undefined, params, body: m[3], uses: new Set() });
    }
    if (mainSrc === null) throw new Error('Empty expression');
    // pass 2: compile bodies (all names are visible)
    for (const d of defs) {
      const node = compileExpr(d.body, { funcs: scope.funcs, vars: scope.vars, params: d.params, uses: d.uses });
      if (d.isFn) scope.funcs[d.name].call = (c, args) => guard(d.name + '()', () => node({ t: c.t, sr: c.sr, d: c.d, n: c.n, bpm: c.bpm, l: args }));
      else scope.vars[d.name].node = c => guard(d.name, () => node(c));
    }
    const main = compileExpr(mainSrc, { funcs: scope.funcs, vars: scope.vars, params: [] });
    return c => { depth = 0; calls = 0; return main(c); };   // each sample gets a fresh call budget
  }

  // Notes: "A4(1) C#3(0.5) Bb2 R(2)"  -> [{n: semitones from A4 (or null for a rest), beats}]
  // The duration in parentheses is in beats (default 1); R is a rest. Commas and newlines also separate notes;
  // '//' starts a comment that runs to the end of the line.
  const SEMI = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  function parseNotes(text) {
    const src = text.split('\n').map(l => l.replace(/(^|\s)\/\/.*/, '')).join(' ');
    const toks = src.replace(/\s+\(/g, '(').split(/[\s,]+/).filter(Boolean);
    const out = [];
    for (const tk of toks) {
      const m = /^(?:([A-Ga-g])([#b]?)(-?\d+)|[Rr])(?:\((\d*\.?\d+)\))?$/.exec(tk);
      if (!m) throw new Error('Bad note "' + tk + '" - write e.g. A4(1) C#3(0.5) Bb2(2) R(1)');
      const beats = m[4] === undefined ? 1 : parseFloat(m[4]);
      if (!(beats > 0)) throw new Error('Duration must be above 0 in "' + tk + '"');
      if (m[1] === undefined) { out.push({ n: null, beats }); continue; }
      const midi = 12 * (parseInt(m[3], 10) + 1) + SEMI[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
      out.push({ n: midi - 69, beats });
    }
    return out;
  }

  root.MathSynth = { compile, parseNotes, builtins: Object.keys(FUNCS), constants: ['t', 'sr', 'd', 'n', 'bpm', 'spb', ...Object.keys(CONSTS)] };
  if (typeof module !== 'undefined') module.exports = root.MathSynth;
})(typeof window !== 'undefined' ? window : globalThis);
