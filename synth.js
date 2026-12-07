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
    saw: x => 2 * fract(x) - 1,
    square: x => (fract(x) < 0.5 ? 1 : -1),
    tri: x => 4 * Math.abs(fract(x) - 0.5) - 1,
  };
  const CONSTS = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI };

  function tokenize(s) {
    const out = [], re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_]\w*)|(\*\*|<=|>=|==|!=|[-+*\/%^(),<>]))/y;
    let i = 0;
    while (i < s.length) {
      if (/^\s*$/.test(s.slice(i))) break;
      re.lastIndex = i;
      const m = re.exec(s);
      if (!m) throw new Error('Unexpected character "' + s.slice(i).trim()[0] + '"');
      i = re.lastIndex;
      if (m[1] !== undefined) out.push({ k: 'num', v: parseFloat(m[1]) });
      else if (m[2] !== undefined) out.push({ k: 'id', v: m[2] });
      else out.push({ k: 'op', v: m[3] === '**' ? '^' : m[3] });
    }
    return out;
  }

  // Grammar: cmp > add > mul > unary > pow(right assoc) > primary
  // scope: { funcs: {name: {arity, call(ctx,args)}}, vars: {name: node}, params: [names] }
  function compileExpr(src, scope) {
    const toks = tokenize(src);
    if (!toks.length) throw new Error('Empty expression');
    let p = 0;
    const peek = () => toks[p], isOp = v => toks[p] && toks[p].k === 'op' && toks[p].v === v;
    const expect = v => { if (!isOp(v)) throw new Error('Expected "' + v + '"'); p++; };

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
      if (t.k === 'op' && t.v === '(') { const e = cmp(); expect(')'); return e; }
      if (t.k === 'id') {
        if (isOp('(')) {
          const uf = scope.funcs[t.v], fn = uf ? null : FUNCS[t.v];
          if (!uf && !fn) {
            const mine = Object.keys(scope.funcs);
            const near = mine.find(n => n.toLowerCase() === t.v.toLowerCase());
            throw new Error('Unknown function "' + t.v + '"' + (near ? ' (did you mean "' + near + '"?)' : mine.length ? ' (your functions: ' + mine.join(', ') + ')' : ''));
          }
          p++;
          const args = [];
          if (!isOp(')')) { do { args.push(cmp()); } while (isOp(',') && p++); }
          expect(')');
          if (uf) {
            if (scope.uses) scope.uses.add(t.v);
            if (args.length !== uf.arity) throw new Error(t.v + '() takes ' + uf.arity + ' argument(s), got ' + args.length);
            return c => uf.call(c, args.map(a => a(c)));
          }
          if (fn.length && args.length < fn.length) throw new Error(t.v + '() needs ' + fn.length + ' argument(s)');
          switch (args.length) {
            case 0: return () => fn();
            case 1: { const [a] = args; return c => fn(a(c)); }
            case 2: { const [a, b] = args; return c => fn(a(c), b(c)); }
            default: return c => fn(...args.map(a => a(c)));
          }
        }
        const pi = scope.params.indexOf(t.v);
        if (pi >= 0) return c => c.l[pi];
        if (scope.vars[t.v]) { const ent = scope.vars[t.v]; if (scope.uses) scope.uses.add(t.v); return c => ent.node(c); }
        if (t.v === 't') return c => c.t;
        if (t.v === 'sr') return c => c.sr;
        if (t.v === 'd') return c => c.d;
        if (t.v in CONSTS) { const v = CONSTS[t.v]; return () => v; }
        throw new Error('Unknown variable "' + t.v + '"');
      }
      throw new Error('Unexpected "' + t.v + '"');
    }

    const ast = cmp();
    if (p < toks.length) throw new Error('Unexpected "' + toks[p].v + '"');
    return ast; // takes ctx {t, sr, d, l}
  }

  const RESERVED = new Set(['t', 'sr', 'd', ...Object.keys(CONSTS), ...Object.keys(FUNCS)]);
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
          if (RESERVED.has(q) || seen.has(q)) throw new Error('Bad parameter "' + q + '" in ' + name + '()');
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
      if (d.isFn) scope.funcs[d.name].call = (c, args) => node({ t: c.t, sr: c.sr, d: c.d, l: args });
      else scope.vars[d.name].node = node;
    }
    // reject circular definitions (they would never finish)
    const byName = Object.fromEntries(defs.map(d => [d.name, d]));
    const state = {};
    const visit = (n, path) => {
      if (state[n] === 2) return;
      if (state[n] === 1) throw new Error('Circular definition: ' + path.slice(path.indexOf(n)).concat(n).join(' → '));
      state[n] = 1;
      for (const u of byName[n].uses) visit(u, path.concat(n));
      state[n] = 2;
    };
    defs.forEach(d => visit(d.name, []));
    return compileExpr(mainSrc, { funcs: scope.funcs, vars: scope.vars, params: [] });
  }

  root.MathSynth = { compile, builtins: Object.keys(FUNCS), constants: ['t', 'sr', 'd', ...Object.keys(CONSTS)] };
  if (typeof module !== 'undefined') module.exports = root.MathSynth;
})(typeof window !== 'undefined' ? window : globalThis);
