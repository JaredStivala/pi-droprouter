import assert from "node:assert/strict";
import { test } from "node:test";
import register, { toModels } from "./index.ts";

const row = (id: string, messages: object = {}, extra: object = {}) => ({
	id,
	name: id.toUpperCase(),
	type: "chat",
	context_length: 200000,
	pricing: { input_per_million: 2, output_per_million: 8 },
	capabilities: {
		agents: { claude_code: true },
		endpoints: { "/v1/messages": { tools: true, input_modalities: ["text"], max_output_tokens: 128000, settings: {}, ...messages } },
	},
	...extra,
});

const LIST = {
	data: [
		row("thinker", {
			input_modalities: ["text", "image", "file"],
			settings: { "output_config.effort": ["low", "high", "max"], "thinking.type": ["disabled"], temperature: {} },
		}),
		row("always-thinks", { settings: { "output_config.effort": ["high"] } }),
		row("plain", { max_output_tokens: 8192 }, { pricing: { input_per_million: 2, output_per_million: 8, cached_input_per_million: 0.2 } }),
		row("no-tools", { tools: false }),
		{ id: "picture", type: "image" },
		null,
	],
};

/** Run the extension against a fake pi and a fake model list. */
async function load(t: any, answer: () => Response) {
	const requests: { url: string; headers: Headers }[] = [];
	t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
		requests.push({ url, headers: new Headers(init.headers) });
		return answer();
	});
	const found: any = { handlers: {}, requests };
	await register({
		registerProvider: (id: string, config: object) => Object.assign(found, { id, config }),
		on: (name: string, handler: unknown) => (found.handlers[name] = handler),
	} as any);
	return found;
}

test("keeps only chat models that work with tools", () => {
	assert.deepEqual(toModels(LIST).map((m) => m.id), ["thinker", "always-thinks", "plain"]);
	assert.deepEqual(toModels({}), []);
	assert.deepEqual(toModels(null), []);
});

test("maps limits, thinking levels, images and prices", () => {
	const [thinker, always, plain] = toModels(LIST) as any[];
	assert.deepEqual(thinker.input, ["text", "image"]);
	assert.equal(thinker.maxTokens, 32768);
	assert.deepEqual(thinker.thinkingLevelMap, { minimal: null, low: "low", medium: null, high: "high", xhigh: null, max: "max" });
	assert.equal(thinker.compat.supportsTemperature, true);
	assert.equal(always.thinkingLevelMap.off, null);
	assert.equal(plain.reasoning, false);
	assert.equal(plain.maxTokens, 8192);
	assert.deepEqual(plain.cost, { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 2 });
});

test("registers one provider and sends no key for the list", async (t) => {
	const found = await load(t, () => Response.json(LIST));
	assert.equal(found.id, "droprouter");
	assert.equal(found.config.apiKey, "$DROPROUTER_API_KEY");
	assert.equal(found.config.models.length, 3);
	assert.equal(found.requests[0].url, "https://droprouter.com/v1/models");
	assert.equal(found.requests[0].headers.has("authorization") || found.requests[0].headers.has("x-api-key"), false);
});

test("starts when the list is unavailable, then refreshes", async (t) => {
	let up = false;
	const found = await load(t, () => (up ? Response.json(LIST) : new Response("", { status: 503 })));
	assert.deepEqual(found.config.models, []);
	up = true;
	const signal = new AbortController().signal;
	assert.deepEqual(await found.config.refreshModels({ allowNetwork: false, signal }), []);
	assert.equal((await found.config.refreshModels({ allowNetwork: true, signal })).length, 3);
	assert.equal((await found.config.refreshModels({ allowNetwork: false, signal })).length, 3);
});

test("marks only DropRouter's own length error for compaction", async (t) => {
	const { handlers } = await load(t, () => Response.json(LIST));
	const message = { role: "assistant", provider: "droprouter", stopReason: "error", errorMessage: "400 This conversation is too long for x." };
	assert.match(handlers.message_end({ message }).message.errorMessage, /^context_length_exceeded/);
	assert.equal(handlers.message_end({ message: { ...message, provider: "other" } }), undefined);
	assert.equal(handlers.message_end({ message: { ...message, errorMessage: "429 busy" } }), undefined);
});
