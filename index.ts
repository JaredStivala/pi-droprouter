/**
 * DropRouter as a pi model provider.
 *
 * Reads the public model list when pi starts, so /model shows what is live now with each model's limits,
 * thinking levels, image support and price. pi stores the key and makes every request.
 */
import type { ExtensionAPI, ProviderModelConfig } from "@earendil-works/pi-coding-agent";

const PROVIDER = "droprouter";
// pi's Anthropic client adds /v1/messages. That endpoint takes images and tools for every model that supports them.
const BASE_URL = "https://droprouter.com";
const TIMEOUT_MS = 5000;
// Balance is held for the whole output limit while a request runs, so don't ask for 128k each time.
const MAX_OUTPUT = 32768;

export function toModels(payload: any): ProviderModelConfig[] {
	const models: ProviderModelConfig[] = [];
	for (const row of Array.isArray(payload?.data) ? payload.data : []) {
		const messages = row?.capabilities?.endpoints?.["/v1/messages"];
		// This flag marks the models that work with a coding agent's tools on this endpoint.
		if (row?.type !== "chat" || !messages?.tools || !row.capabilities.agents?.claude_code) continue;

		const settings = messages.settings ?? {};
		const efforts: string[] = settings["output_config.effort"] ?? [];
		const level = (name: string) => (efforts.includes(name) ? name : null);
		const price = row.pricing ?? {};
		const input = price.input_per_million ?? 0;

		models.push({
			id: row.id,
			name: row.name ?? row.id,
			reasoning: efforts.length > 0,
			// null hides a level the model doesn't have.
			thinkingLevelMap: {
				...(settings["thinking.type"]?.includes("disabled") ? {} : { off: null }),
				minimal: null,
				low: level("low"),
				medium: level("medium"),
				high: level("high"),
				xhigh: level("xhigh"),
				max: level("max"),
			},
			input: messages.input_modalities?.includes("image") ? ["text", "image"] : ["text"],
			cost: {
				input,
				output: price.output_per_million ?? 0,
				cacheRead: price.cached_input_per_million ?? input,
				cacheWrite: input,
			},
			contextWindow: row.context_length ?? 128000,
			maxTokens: Math.min(messages.max_output_tokens ?? MAX_OUTPUT, MAX_OUTPUT),
			compat: {
				forceAdaptiveThinking: efforts.length > 0,
				supportsTemperature: "temperature" in settings,
				supportsEagerToolInputStreaming: false,
				supportsLongCacheRetention: false,
			},
		});
	}
	return models;
}

async function fetchModels(signal?: AbortSignal): Promise<ProviderModelConfig[]> {
	const timeout = AbortSignal.timeout(TIMEOUT_MS);
	// The list is public, so no key is sent.
	const response = await fetch(`${BASE_URL}/v1/models`, {
		headers: { accept: "application/json", "user-agent": "pi-droprouter" },
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
	if (!response.ok) throw new Error(`DropRouter model list: HTTP ${response.status}`);
	const models = toModels(await response.json());
	if (models.length === 0) throw new Error("DropRouter model list: no models");
	return models;
}

export default async function (pi: ExtensionAPI) {
	let models: ProviderModelConfig[] = [];
	try {
		models = await fetchModels();
	} catch {
		// Offline or slow: pi still starts, and the next refresh fills the list.
	}

	pi.registerProvider(PROVIDER, {
		name: "DropRouter",
		baseUrl: BASE_URL,
		apiKey: "$DROPROUTER_API_KEY",
		api: "anthropic-messages",
		models,
		async refreshModels({ allowNetwork, signal }) {
			if (allowNetwork) models = await fetchModels(signal);
			return models;
		},
	});

	// pi compacts and retries when it recognizes this code. DropRouter words the error differently.
	pi.on("message_end", (event) => {
		const { message } = event;
		if (message.role !== "assistant" || message.provider !== PROVIDER) return;
		if (message.stopReason !== "error" || !/conversation is too long for/i.test(message.errorMessage ?? "")) return;
		return { message: { ...message, errorMessage: `context_length_exceeded: ${message.errorMessage}` } };
	});
}
