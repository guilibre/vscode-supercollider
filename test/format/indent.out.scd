(
SynthDef(\pad, { |out = 0, freq = 220|
    var sig = Saw.ar(freq * [1, 1.01]);
    sig = LPF.ar(sig,
        2000);
    Out.ar(out, sig * 0.1);
}).add;
)

(
Pbind(
    \instrument, \pad,
    \degree, Pseq([0, 2, 4], inf)
).play;
)

if (x > 1) {
    "big".postln;
} {
    "small".postln;
};

/* a comment
      kept verbatim */
x = "multi
   line string";
~a = [
    1, 2,
    3];
