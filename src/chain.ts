import type { map } from "./index";

type Method = (...args: any[]) => any;
type MethodKeys<V> = keyof V & keyof {
  [K in keyof V & PropertyKey as V[K] extends Method ? K : never]: V[K]
};

// Parameters and ReturnType only see the last signature. Keep up to four
// argument/result pairs in declaration order to cover methods like String.replace.
type CallList<F> = F extends {
  (...args: infer A): infer R;
  (...args: infer B): infer S;
  (...args: infer C): infer T;
  (...args: infer D): infer U;
} ? [[A, R], [B, S], [C, T], [D, U]] : [];

type Calls<F> = CallList<F>[number];

type Result<List, Args> = List extends [[infer Params, infer R], ...infer Rest]
  ? Args extends Params ? R : Result<Rest, Args>
  : never;

type ExtraArgs<Call, V> = Call extends [[infer First, ...infer Tail], unknown]
  ? [V] extends [First] ? Tail : never
  : never;

// A "this" constraint alone doesn't hide array method names from completions.
type ArrayMethod<V, K> = V extends readonly unknown[] ? K : never;
type GenericArrayKey<V> = ArrayMethod<V,
  "map" | "filter" | "find" | "flat" | "flatMap" | "reduce" | "reduceRight"
>;

type PlainMethodKey<V> = Exclude<MethodKeys<V>, GenericArrayKey<V>>;

// The editor uses the first candidate while a call is incomplete, even when
// the first argument is a function. Include its parameter choices as well.
type StepArgs<V, F> = F extends keyof V ? Calls<V[F]>[0]
  : F extends Method
    // Extracting the parameters of <T, K extends keyof T>(v: T, key: K)
    // gives [unknown, never]. The chain already knows T.
    ? Parameters<F> extends [unknown, never] ? [key: keyof V]
      : F extends typeof map ? V extends (infer T)[] ? [key: keyof T] : never
      : ExtraArgs<Calls<F>, V>
    : unknown[];

type StepResult<V, F, A> = F extends keyof V ? Result<CallList<V[F]>, A>
  : F extends Method ? ReturnType<F> : unknown;

export interface Chain<V> {
  // Retain labels for optional parameters such as join(separator?) and
  // slice(start?, end?). Infer the argument tuple for overloaded methods.
  fn<const F, const A extends StepArgs<V, F>>(
    // Only named methods may resolve here. Function calls use the overloads below.
    this: F extends PlainMethodKey<V> ? unknown : never,
    func: F extends Method | PlainMethodKey<V> ? F : PlainMethodKey<V>,
    ...args: [] extends StepArgs<V, F> ? StepArgs<V, F> : A
  ): Chain<StepResult<V, F, A>>;

  // map is overloaded and generic, so extracting its parameters loses the item type.
  fn<T>(
    this: { value: T[] },
    func: typeof map,
    iteratee?: undefined,
  ): Chain<T[]>;
  fn<T, R>(
    this: { value: T[] },
    func: typeof map,
    iteratee: (item: T, index: number, collection: T[]) => R,
  ): Chain<R[]>;
  fn<T, K extends keyof T>(
    this: { value: T[] },
    func: typeof map,
    key: K,
  ): Chain<T[K][]>;

  fn<const Args extends any[], R>(
    func: (value: V, ...args: Args) => R,
    ...args: Args
  ): Chain<R>;
  // Keep literal arguments distinct when they select different overloads.
  fn<F extends Method, const A extends ExtraArgs<Calls<F>, V>>(
    func: F,
    ...args: A
  ): Chain<Result<CallList<F>, [V, ...A]>>;

  // These generic array methods infer a new result type from their arguments.
  fn<T, R, K extends ArrayMethod<V, "map" | "flatMap">, This = undefined>(
    this: { value: readonly T[] },
    func: K,
    callback: (this: This, item: T, index: number, array: V) => R,
    thisArg?: This,
  ): Chain<K extends "map" ? R[] : FlatArray<R[], 1>[]>;
  fn<T, S extends T, K extends ArrayMethod<V, "filter" | "find">, This = undefined>(
    this: { value: readonly T[] },
    func: K,
    predicate: (this: This, item: T, index: number, array: V) => item is S,
    thisArg?: This,
  ): Chain<K extends "filter" ? S[] : S | undefined>;
  fn<T, K extends ArrayMethod<V, "filter" | "find">, This = undefined>(
    this: { value: readonly T[] },
    func: K,
    predicate: (this: This, item: T, index: number, array: V) => unknown,
    thisArg?: This,
  ): Chain<K extends "filter" ? T[] : T | undefined>;
  fn<Depth extends number = 1>(
    this: { value: readonly unknown[] },
    func: ArrayMethod<V, "flat">,
    depth?: Depth,
  ): Chain<FlatArray<V, Depth>[]>;
  fn<T>(
    this: { value: readonly T[] },
    func: ArrayMethod<V, "reduce" | "reduceRight">,
    callback: (acc: T, item: T, index: number, array: V) => T,
  ): Chain<T>;
  fn<T, R>(
    this: { value: readonly T[] },
    func: ArrayMethod<V, "reduce" | "reduceRight">,
    callback: (acc: R, item: T, index: number, array: V) => R,
    initial: R,
  ): Chain<R>;
  fn<K extends PlainMethodKey<V>, const A extends Calls<V[K]>[0]>(
    func: K,
    ...args: A
  ): Chain<Result<CallList<V[K]>, A>>;
  value: V;
}

/**
 * Pass each result to a function or call a method on it. Read the final result from .value.
 * https://dev.to/munawwar/lodash-chaining-revisited-1c5d
 */
export function chain<V>(value: V): Chain<V> {
  function fn(func: Method | PropertyKey, ...args: unknown[]) {
    if (typeof func === 'function') {
      return chain(func(value, ...args));
    }
    return chain((value as Record<PropertyKey, Method>)[func](...args));
  }
  return { fn, value };
}
