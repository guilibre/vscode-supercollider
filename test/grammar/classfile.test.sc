// SYNTAX TEST "source.supercollider" "class file"

MyClass : Object {
// <------- entity.name.type.class.supercollider
//      ^ punctuation.separator.inheritance.supercollider
//        ^^^^^^ entity.other.inherited-class.supercollider
    classvar <>default;
//  ^^^^^^^^ storage.type.supercollider
//           ^^ storage.modifier.accessor.supercollider
    *new { ^super.new.init }
//  ^ storage.modifier.static.supercollider
//   ^^^ entity.name.function.supercollider
    init { _MyPrimitive }
//  ^^^^ entity.name.function.supercollider
//         ^^^^^^^^^^^^ support.function.primitive.supercollider
}

+ String {
// <- storage.modifier.extension.supercollider
//^^^^^^ entity.name.type.class.supercollider
}
