import { expect } from "expect";
import path from "node:path";
import ts from "typescript";

// Check editor suggestions at incomplete calls, which tsc alone can't test.
describe("chain completions", () => {
	const file = path.resolve("tests/chain-editor.ts");
	const prelude = `
		import { chain, map } from "../src";
		const array = [1, 2];
		const people = [{ id: 1, name: "Ada" }];
		const obj = { count: 1, say(word: "yes" | "no") { return word; } };
		function read<T, K extends keyof T>(value: T, key: K) { return value[key]; }
		function op(xs: number[], method: "join" | "slice") { return xs[method](); }
	`;
	let source = prelude;
	let version = 0;
	const service = ts.createLanguageService({
		...ts.sys,
		useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
		getCompilationSettings: () => ({
			strict: true,
			target: ts.ScriptTarget.ES2022,
			module: ts.ModuleKind.NodeNext,
			types: [],
		}),
		getScriptFileNames: () => [file],
		getScriptVersion: name => (name === file ? String(version) : "0"),
		getScriptSnapshot(name) {
			const text = name === file ? source : ts.sys.readFile(name);
			return text === undefined
				? undefined
				: ts.ScriptSnapshot.fromString(text);
		},
		getDefaultLibFileName: ts.getDefaultLibFilePath,
	});
	after(() => service.dispose());

	function cursor(code: string) {
		source = prelude + code.replace("|", "");
		version++;
		return prelude.length + code.indexOf("|");
	}

	function suggestions(code: string) {
		const info = service.getCompletionsAtPosition(file, cursor(code), {});
		return info?.entries.map(entry => entry.name).sort() ?? [];
	}

	it("suggests callable keys of the current value", () => {
		const keys = suggestions('chain(array).fn("j|")');
		expect(keys).toContain("join");
		expect(keys).not.toContain("length");
		expect(suggestions('chain(obj).fn("|")')).toEqual(["say"]);
		const next = suggestions('chain(array).fn("join", ",").fn("|")');
		expect(next).toContain("toUpperCase");
		expect(next).not.toContain("map");
		expect(next).not.toContain("length");
	});

	it("suggests literal arguments of passed functions and named methods", () => {
		expect(suggestions('chain(array).fn(op, "j|")')).toEqual(["join", "slice"]);
		expect(suggestions('chain(array).fn(read, "j|")')).toContain("join");
		expect(suggestions('chain(obj).fn("say", "|")')).toEqual(["no", "yes"]);
	});

	it("suggests the element properties in map keys and callbacks", () => {
		const keys = ["id", "name"];
		expect(suggestions('chain(people).fn(map, "|")')).toEqual(keys);
		expect(suggestions("chain(people).fn(map, p => p.|)")).toEqual(keys);
		expect(suggestions('chain(people).fn("map", p => p.|)')).toEqual(keys);
	});

	function signature(code: string) {
		const help = service.getSignatureHelpItems(file, cursor(code), undefined);
		return help?.items[help.selectedItemIndex].parameters;
	}

	it("shows relevant parameter hints before and after selecting a method", () => {
		const partial = signature('chain(array).fn("j|")');
		expect(ts.displayPartsToString(partial?.[0].displayParts)).toContain(
			'"join"',
		);
		const passed = signature('chain(array).fn(op, "j|")');
		expect(ts.displayPartsToString(passed?.[1].displayParts)).toContain(
			'"join"',
		);
		expect(signature('chain(array).fn("join", |)')?.[1].name).toBe("separator");
		expect(signature('chain(array).fn("slice", 1, |)')?.[2].name).toBe("end");
	});
});
