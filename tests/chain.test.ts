import expect from "expect";
import { chain, compact, find, identity, last, map, reverse, uniq, uniqBy } from "../src";

// The second argument distinguishes overloads with the same input type.
function convert(input: number, format: "text"): string;
function convert(input: number, format: "flag"): boolean;
function convert(input: string, format: "number"): number;
function convert(input: string, format: "date"): Date;
function convert(input: number | string, format: string) {
	switch (format) {
		case "text":
			return String(input);
		case "flag":
			return Boolean(input);
		case "number":
			return Number(input);
		case "date":
			return new Date(input);
	}
}

describe("chain", () => {
	it("preserves the input type when map has no iteratee", () => {
		const direct: number[] = map([1, 2]);
		const items = chain([1, 2]);
		const implicit: number[] = items.fn(map).value;
		const explicit: number[] = items.fn(map, undefined).value;
		expect(direct).toEqual([1, 2]);
		expect(implicit).toEqual([1, 2]);
		expect(explicit).toEqual(implicit);
	});

	it("passes optional and rest arguments after the current value", () => {
		const join = (head: string, separator = ",", ...tail: string[]) =>
			[head, ...tail].join(separator);
		const single: string = chain("a").fn(join).value;
		const joined: string = chain("a").fn(join, "-", "b", "c").value;
		expect(single).toBe("a");
		expect(joined).toBe("a-b-c");
	});

	it("infers each function's input from the previous result", () => {
		const result: string | undefined = chain([1, 2, 3])
			.fn(identity)
			.fn((items, factor: number) => items.map(x => x * factor), 2)
			.fn(map, x => x.toFixed(1))
			.fn(last).value;

		expect(result).toBe("6.0");
	});

	it("infers property and callback results across map steps", () => {
		const result: number[] = chain([{ id: "a" }, { id: "bc" }])
			.fn(map, "id")
			.fn("map", (id, index) => id.length + index).value;

		expect(result).toEqual([1, 3]);
	});

	it("keeps the result of a generic predicate function after map", () => {
		const result: number | undefined = chain([1, 2, 3])
			.fn(map, x => x * 2)
			.fn(find, x => x > 2).value;

		expect(result).toBe(4);
	});

	it("selects unary overloads using the current value", () => {
		function toggle(x: number): string;
		function toggle(x: string): number;
		function toggle(x: number | string) {
			return typeof x === "number" ? String(x) : Number(x);
		}

		const text: string = chain(42).fn(toggle).value;
		const number: number = chain(text).fn(toggle).value;
		const parsed: number = chain({ toggle }).fn("toggle", text).value;
		const digits: string = chain({ toggle }).fn("toggle", number).value;
		expect([text, number, parsed, digits]).toEqual(["42", 42, 42, "42"]);
	});

	it("matches all four function overloads by input and extra arguments", () => {
		const text = chain(42).fn(convert, "text").value;
		const flag = chain(0).fn(convert, "flag").value;
		const amount = chain("42").fn(convert, "number").value;
		const date = chain("2024-01-01").fn(convert, "date").value;

		const results: [string, boolean, number, Date] = [text, flag, amount, date];
		expect(results).toEqual(["42", false, 42, new Date("2024-01-01")]);
	});

	it("matches all four method overloads on the same receiver", () => {
		const obj = chain({ convert });
		const text = obj.fn("convert", 42, "text").value;
		const flag = obj.fn("convert", 0, "flag").value;
		const amount = obj.fn("convert", "42", "number").value;
		const date = obj.fn("convert", "2024-01-01", "date").value;

		const results: [string, boolean, number, Date] = [text, flag, amount, date];
		expect(results).toEqual(["42", false, 42, new Date("2024-01-01")]);
	});

	it("supports string and custom matchers with replacement text or callbacks", () => {
		const text = chain("ab");
		const matcher = {
			[Symbol.replace](
				s: string,
				replacement: string | ((match: string) => string),
			) {
				return typeof replacement === "string"
					? s + replacement
					: replacement(s);
			},
		};
		const splitter = { [Symbol.split]: (s: string) => [s, s] };
		const results: string[] = [
			text.fn("replace", "a", "x").value,
			text.fn("replace", /a/, match => match.toUpperCase()).value,
			text.fn("replace", matcher, "!").value,
			text.fn("replace", matcher, match => match.toUpperCase()).value,
		];
		expect(results).toEqual(["xb", "Ab", "ab!", "AB"]);
		expect(text.fn("split", splitter).value).toEqual(["ab", "ab"]);
		expect(text.fn("split", /b/, 1).value).toEqual(["a"]);
	});

	it("passes the callback receiver, index and array to native map and flatMap", () => {
		const items = chain([1, 2] as const);
		const options = { factor: 2 };
		const mapped: string[] = items.fn(
			"map",
			function (this: typeof options, n, i, xs) {
				return String(this.factor * n + i + xs.length);
			},
			options,
		).value;
		const flattened: number[] = items.fn(
			"flatMap",
			function (this: typeof options, n) {
				return [n, n * this.factor];
			},
			options,
		).value;
		expect(mapped).toEqual(["4", "7"]);
		expect(flattened).toEqual([1, 2, 2, 4]);
	});

	it("narrows filter and find results only for type guards", () => {
		const mixed = chain([1, "a", 2]);
		const isText = (item: string | number): item is string =>
			typeof item === "string";
		const strings: string[] = mixed.fn("filter", isText).value;
		const first: string | undefined = mixed.fn("find", isText).value;
		function atOddIndex(
			this: { remainder: number },
			_: string | number,
			index: number,
		) {
			return index % 2 === this.remainder;
		}
		const options = { remainder: 1 };
		const odd = mixed.fn("filter", atOddIndex, options).value;
		const match = mixed.fn("find", atOddIndex, options).value;
		expect([strings, first, odd, match]).toEqual([["a"], "a", ["a"], "a"]);
	});

	it("respects the depth passed to flat", () => {
		const items = chain([[[1]], [[2]]]);
		const unchanged: number[][][] = items.fn("flat", 0).value;
		const shallow: number[][] = items.fn("flat").value;
		const deep: number[] = items.fn("flat", 2).value;
		expect(unchanged).toEqual(items.value);
		expect(shallow).toEqual([[1], [2]]);
		expect(deep).toEqual([1, 2]);
	});

	it("infers the accumulator with and without an initial value", () => {
		const numbers = chain("1;2,3")
			.fn("replace", ";", ",")
			.fn("split", ",")
			.fn("map", x => Number(x));

		const subtract = (a: number, b: number) => a - b;
		const left: number = numbers.fn("reduce", subtract).value;
		const right: number = numbers.fn("reduceRight", subtract).value;
		const seededLeft: number = numbers.fn("reduce", subtract, 10).value;
		const seededRight: number = numbers.fn("reduceRight", subtract, 10).value;
		const forward: string = numbers.fn(
			"reduce",
			(s, n) => s + n.toFixed(),
			"",
		).value;
		const backward: string = numbers.fn(
			"reduceRight",
			(s, n) => s + n.toFixed(),
			"",
		).value;

		expect([left, right, seededLeft, seededRight]).toEqual([-4, 0, 4, 4]);
		expect([forward, backward]).toEqual(["123", "321"]);
	});

	it("preserves array element types through flattening and narrowing", () => {
		const result: number[] = chain([
			[1, "a"],
			[2, "b"],
		])
			.fn("flat")
			.fn("filter", item => typeof item === "number")
			.fn("flatMap", n => [n, n * 2]).value;
		expect(result).toEqual([1, 2, 2, 4]);
	});

	it("accepts numeric and symbol method keys", () => {
		const key = Symbol("multiply");
		const obj = chain({
			base: 3,
			0() {
				return this.base;
			},
			[key](n: number) {
				return this.base * n;
			},
		});
		const base: number = obj.fn(0).value;
		const product: number = obj.fn(key, 4).value;
		expect([base, product]).toEqual([3, 12]);
	});

	it("does not misclassify other array functions as map", () => {
		const people = [
			{ id: 1, name: "Ada" },
			{ id: 1, name: "Grace" },
			{ id: 2, name: "Lin" },
		];
		const unique: { id: number; name: string }[] = chain(people).fn(uniqBy, "id").value;
		const reversed: { id: number; name: string }[] = chain(people).fn(reverse).value;
		const toStrings = (xs: number[]) => xs.map(String);
		const strings: string[] = chain([1, 2]).fn(toStrings).value;
		expect(unique).toEqual([
			{ id: 1, name: "Ada" },
			{ id: 2, name: "Lin" },
		]);
		expect(reversed).toEqual([...people].reverse());
		expect(strings).toEqual(["1", "2"]);
	});

	it("preserves overload precedence on methods", () => {
		function parse(x: "json"): { parsed: true };
		function parse(x: string): string;
		function parse(x: string) {
			return x === "json" ? { parsed: true } : x;
		}
		const parser = { parse };
		const parsed: { parsed: true } = chain(parser).fn("parse", "json").value;
		const raw: string = chain(parser).fn("parse", "text").value;
		expect(parsed).toEqual({ parsed: true });
		expect(raw).toBe("text");
	});

	it("calls methods on the current value and preserves their receiver", () => {
		const result: string = chain(["a", "b", "c"])
			.fn("slice", 1)
			.fn("join", "-")
			.fn("toUpperCase").value;

		expect(result).toBe("B-C");
	});
});

// These calls must fail type checking and should never run.
function invalidCalls() {
	// @ts-expect-error The current value is a number.
	chain(1).fn((text: string) => text.length);
	// @ts-expect-error The second parameter is required.
	chain(1).fn((n, factor: number) => n * factor);
	// @ts-expect-error A property cannot be called as a method.
	chain([1]).fn("length");
	// @ts-expect-error toFixed expects a number.
	chain(1).fn("toFixed", "2");
	// @ts-expect-error No split overload accepts a number as its separator.
	chain("abc").fn("split", 1);
	// @ts-expect-error The reducer must return the accumulator type.
	chain([1, 2]).fn("reduce", (sum, n) => String(sum + n), 0);
	// @ts-expect-error A number input has no date conversion.
	chain(42).fn(convert, "date");
	// @ts-expect-error The method overloads also require matching arguments.
	chain({ convert }).fn("convert", "42", "flag");
	// @ts-expect-error map requires an array as the current value.
	chain(1).fn(map);
	// @ts-expect-error The property must exist on the array element.
	chain([{ id: 1 }]).fn(map, "missing");
	// @ts-expect-error The callback receives numbers.
	chain([1]).fn(map, (x: string) => x.length);
	// @ts-expect-error Native array map requires a callback.
	chain([1]).fn("map");
	// @ts-expect-error flatMap passes numbers to its callback.
	chain([1]).fn("flatMap", (s: string) => s.split(""));
	const byIndex = chain([1, "a"]).fn("filter", (_, i) => i > 0);
	// @ts-expect-error Filtering by an index does not narrow the item type.
	byIndex.value[0].toUpperCase();
	// @ts-expect-error The depth must be numeric.
	chain([[1]]).fn("flat", "2");
	// @ts-expect-error Without an initial value the accumulator is a number.
	chain([1, 2]).fn("reduceRight", (a, b) => String(a + b));
	// @ts-expect-error find may not find a matching element.
	chain([1, "a"])
		.fn("find", x => typeof x === "string")
		.value.toUpperCase();
	const strings = chain([1]).fn(map, n => n.toFixed());
	// @ts-expect-error map returned strings.
	strings.fn("map", s => s.toFixed());
	// @ts-expect-error reverse does not accept extra arguments.
	chain([{ id: 1 }]).fn(reverse, "id");
	// @ts-expect-error uniq does not accept extra arguments.
	chain([{ id: 1 }]).fn(uniq, "id");
	// @ts-expect-error compact does not accept extra arguments.
	chain([1, 0, 2]).fn(compact, "toFixed");
	// @ts-expect-error A unary array function does not accept map's iteratee.
	chain([1, 2]).fn((xs: number[]) => xs.map(String), x => x + 1);
	chain([1, 2]).fn(
		// @ts-expect-error thisArg must match the callback's declared this type.
		"map",
		function (this: { factor: number }, n) {
			return n * this.factor;
		},
		{ wrong: 1 },
	);
}
