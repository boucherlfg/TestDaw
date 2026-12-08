const assert = require('assert');
const { compile } = require('./synth.js');
const ev = (s, t = 0) => compile(s)({ t, sr: 44100, d: 1 });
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
assert.throws(() => ev('f(x)=g(x)\ng(x)=f(x)\n1'), /Circular/);
assert.throws(() => ev('f(x)=f(x)\n1'), /Circular/);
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
for (const bad of ['f(x)=x\nf(1,2)','f(x)=f(x)\n1','sin=3\n1','f(x,x)=x\n1','f(x)=x','1\n2','f(x)=y\n1']) assert.throws(() => ev(bad), bad);
for (const bad of ['', '1+', 'foo(1)', 'x', '(1', '1 $ 2', 'sin()']) assert.throws(() => ev(bad), bad);
console.log('ok');
