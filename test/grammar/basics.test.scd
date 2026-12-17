// SYNTAX TEST "source.supercollider" "basic tokens"

// a comment "with string"
// <---------------------- comment.line.double-slash.supercollider

/* outer /* inner */ still comment */
// <------------------------------------ comment.block.supercollider

"str\"ing"
// <---------- string.quoted.double.supercollider
//  ^^ constant.character.escape.supercollider

\sym 'quoted sym' $a $\n
// <---- constant.other.symbol.supercollider
//   ^^^^^^^^^^^^ constant.other.symbol.quoted.supercollider
//                ^^ constant.character.supercollider
//                   ^^^ constant.character.supercollider

16rFF 0xFF 4s 3bb 2pi 1.5e-3 inf
// <----- constant.numeric.radix.supercollider
//    ^^^^ constant.numeric.hex.supercollider
//         ^^ constant.numeric.degree.supercollider
//            ^^^ constant.numeric.degree.supercollider
//                ^ constant.numeric.supercollider
//                 ^^ constant.language.pi.supercollider
//                    ^^^^^^ constant.numeric.supercollider
//                           ^^^ constant.language.supercollider

Pbind(Pseq([1, 2]), \dur, 0.25)
// <----- entity.name.type.class.supercollider
//    ^^^^ entity.name.type.class.supercollider

SinOsc.ar(freq: 440, mul: 0.1)
// <------ entity.name.type.class.supercollider
//    ^ punctuation.accessor.supercollider
//     ^^ entity.name.function.method.supercollider
//        ^^^^ variable.parameter.keyword.supercollider
//                   ^^^ variable.parameter.keyword.supercollider

~buf = this.foo ++ super.bar;
// <---- variable.other.environment.supercollider
//   ^ keyword.operator.assignment.supercollider
//     ^^^^ variable.language.supercollider
//              ^^ keyword.operator.supercollider
//                 ^^^^^ variable.language.supercollider

{ |freq = 440, amp = 0.1, rest ...| var sig; }
//^ punctuation.definition.parameters.begin.supercollider
// ^^^^ variable.parameter.supercollider
//        ^^^ constant.numeric.supercollider
//             ^^^ variable.parameter.supercollider
//                             ^^^ keyword.operator.rest.supercollider
//                                ^ punctuation.definition.parameters.end.supercollider
//                                  ^^^ storage.type.supercollider

{ arg a, b = 2; }
//^^^ storage.type.supercollider
//    ^ variable.parameter.supercollider
//       ^ variable.parameter.supercollider

if (x > 1) { y } { z };
// <-- keyword.control.supercollider

a +.x b
//^^^ keyword.operator.adverb.supercollider
