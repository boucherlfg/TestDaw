const assert = require('assert');
const { compile } = require('./synth.js');
const ev = (s, t = 0, n = 0, bpm = 120) => compile(s)({ t, sr: 44100, d: 1, n, bpm });
const near = (a, b) => assert(Math.abs(a - b) < 1e-9, a + ' != ' + b);
near(ev('1+2*3'), 7); near(ev('(1+2)*3'), 9); near(ev('2^3^2'), 512); near(ev('2**3'), 8);
near(ev('-2^2'), -4); near(ev('sin(pi/2)'), 1); near(ev('pow(2,10)'), 1024);
near(ev('t*2', 0.5), 1); near(ev('5 % 3'), 2); near(ev('1 < 2'), 1); near(ev('saw(0.25)'), -0.5);
near(ev('max(1,2,3)'), 3); near(ev('1e2 + .5'), 100.5);
near(ev('f(x)=x*2\nf(3)'), 6);
near(ev('A=440; osc(f,p)=sin(2*pi*f*t+p)\nosc(A,0)', 1/1760), 1);
near(ev('# c\nsq(x)=x*x; two()=2\nsq(two()+1)'), 9);
near(ev('a(x)=x+1\nb(x)=a(x)*2\nb(1)'), 4);
near(ev('b(x)=a(x)*2\na(x)=x+1\nb(1)'), 4);
near(ev('v=w+1; w=2\nv'), 3);
assert.throws(() => ev('Note(n)=n\nnote(1)'), /did you mean "Note"/);
near(ev('1 & 5'), 5); near(ev('0 & 5'), 0); near(ev('0 | 5'), 5); near(ev('3 | 5'), 3); near(ev('1 && 0 || 7'), 7);
near(ev('(t > 1) & 2 | 3', 0), 3); near(ev('(t > 1) & 2 | 3', 2), 2);
near(ev('1 < 2 & 2 < 3'), 2 < 3 ? 1 : 0);
// laziness: rec never terminates unless the right side is skipped
near(ev('f(x) = 0 & x(1)\nf(2)'), 0);          // x(1) would throw if evaluated
near(ev('f(x) = 4 | x(1)\nf(2)'), 4);
assert.throws(() => ev('f(x) = 1 & x(1)\nf(2)'), /not a function/);
near(ev('apply(f, x) = f(x)\napply(sin, pi/2)'), 1);
near(ev('dbl(x)=x*2\napply(f, x) = f(x)\napply(dbl, 4)'), 8);
near(ev('wave = sin\nwave(pi/2)'), 1);
near(ev('dbl(x)=x*2\ng = dbl\ng(5)'), 10);
near(ev('twice(f, x) = f(f(x))\ninc(x)=x+1\ntwice(inc, 1)'), 3);
near(ev('sum2(f, a, b) = f(a) + f(b)\nsum2(abs, -1, -2)'), 3);
assert(Number.isNaN(ev('sin + 1')));
assert.throws(() => ev('f(x)=x(1)\nf(2)'), /not a function/);
assert.throws(() => ev('apply(f, x) = f(x)\napply(pow, 2)'), /needs 2/);
near(ev('1 ? 2 : 3'), 2); near(ev('0 ? 2 : 3'), 3); near(ev('t > 1 ? 10 : 20', 2), 10);
near(ev('0 ? 1 : 0 ? 2 : 3'), 3); near(ev('1 ? 0 ? 5 : 6 : 7'), 6);   // right-assoc / nesting
near(ev('1 + (1 ? 2 : 3) * 2'), 5); near(ev('1 < 2 & 1 ? 8 : 9'), 8);
near(ev('f(x) = 1 ? 7 : x(1)\nf(2)'), 7);      // lazy: unused branch not evaluated
near(ev('f(x) = 0 ? x(1) : 7\nf(2)'), 7);
near(ev('g(n) = n > 0 ? n + 1 : 0\ng(2)'), 3);
near(ev('max(1 ? 2 : 3, 0 ? 9 : 4)'), 4);
assert.throws(() => ev('1 ? 2'), /Expected ":"/);
assert.throws(() => ev('1 ? : 2'), /./);
// recursion + lazy arguments
near(ev('fact(n) = n <= 1 ? 1 : n * fact(n-1)\nfact(5)'), 120);
near(ev('fib(n) = n < 2 ? n : fib(n-1) + fib(n-2)\nfib(10)'), 55);
near(ev('ev(n) = n == 0 ? 1 : od(n-1)\nod(n) = n == 0 ? 0 : ev(n-1)\nev(10)'), 1);
near(ev('ev(n) = n == 0 ? 1 : od(n-1)\nod(n) = n == 0 ? 0 : ev(n-1)\nev(7)'), 0);
near(ev('harm(k, x) = k < 1 ? 0 : sin(x*k)/k + harm(k-1, x)\nharm(3, pi/2)'), 1 + 0 + (-1) / 3);
// user-defined control flow only works with lazy arguments
near(ev('myif(c, a, b) = c ? a : b\nfact(n) = myif(n <= 1, 1, n * fact(n-1))\nfact(5)'), 120);
near(ev('k(a, b) = a\nf(x) = k(1, x(1))\nf(2)'), 1);   // x(1) would throw if the unused argument were evaluated
near(ev('g(r) = r - r\ng(rand())'), 0);                          // evaluated once, then cached
near(ev('a = 1 ? 5 : a\na'), 5);
assert.throws(() => ev('f(x) = f(x)\nf(1)'), /Recursion too deep/);
assert.throws(() => ev('f(x) = f(x+1) + 1\nf(1)'), /Recursion too deep/);
assert.throws(() => ev('a = a + 1\na'), /Recursion too deep/);
assert.throws(() => ev('f(n) = n < 1 ? 0 : f(n-1) + f(n-1)\nf(40)'), /Too many calls/);
near(ev('f(x) = f(x)\n1'), 1);                                  // fine until it is actually called
// n (pitch, 0 = A4) and bpm
near(ev('440*pow(2, n/12)', 0, 0), 440); near(ev('440*pow(2, n/12)', 0, 12), 880); near(ev('bpm', 0, 0, 90), 90);
near(ev('f(x)=x+n+bpm\nf(1)', 0, 2, 100), 103);              // n and bpm reach inside functions
near(ev('note(n)=n*2\nnote(5)', 0, 99), 10);                  // a parameter may shadow n
assert.throws(() => ev('bpm = 120\n1'), /built-in/);
assert.throws(() => ev('n = 1\n1'), /built-in/);
// tone() and spb
near(ev('tone(0)'), 2 * Math.PI * 440); near(ev('tone(12)'), 2 * Math.PI * 880); near(ev('tone(-12)'), 2 * Math.PI * 220);
near(ev('tone(n)', 0, 7), 2 * Math.PI * 440 * Math.pow(2, 7 / 12));
near(ev('sin(tone(0)*t)', 1 / 1760), 1);                        // quarter period of 440 Hz
near(ev('spb', 0, 0, 120), 0.5); near(ev('spb', 0, 0, 60), 1); near(ev('f()=spb\nf()', 0, 0, 90), 60 / 90);
near(ev('g(tone)=tone+1\ng(2)'), 3);                           // may be shadowed by a parameter
near(ev('h(spb)=spb*2\nh(4)'), 8);
assert.throws(() => ev('spb = 1\n1'), /built-in/);
assert.throws(() => ev('tone(x) = x\n1'), /built-in/);
// note parsing
const pn = require('./synth.js').parseNotes;
const eq = (a, b) => assert.deepStrictEqual(a, b);
eq(pn('A4(1) B4(0.5) C3(2)'), [{ n: 0, beats: 1 }, { n: 2, beats: 0.5 }, { n: -21, beats: 2 }]);
eq(pn('A5 a3(2)'), [{ n: 12, beats: 1 }, { n: -12, beats: 2 }]);
eq(pn('C#4(1) Bb3 R(2)'), [{ n: -8, beats: 1 }, { n: -11, beats: 1 }, { n: null, beats: 2 }]);
eq(pn('A4 (1)\n B4(2),\nC4(1) // comment\nD4'), [{ n: 0, beats: 1 }, { n: 2, beats: 2 }, { n: -9, beats: 1 }, { n: -7, beats: 1 }]);
eq(pn('  '), []);
for (const bad of ['H4(1)', 'A(1)', 'A4(0)', 'A4(1', 'A4(x)', 'A4(1)(2)']) assert.throws(() => pn(bad), /Bad note|Duration/, bad);
for (const bad of ['f(x)=x\nf(1,2)','sin=3\n1','f(x,x)=x\n1','f(x)=x','1\n2','f(x)=y\n1']) assert.throws(() => ev(bad), bad);
for (const bad of ['', '1+', 'foo(1)', 'x', '(1', '1 $ 2', 'sin()']) assert.throws(() => ev(bad), bad);
console.log('ok');
