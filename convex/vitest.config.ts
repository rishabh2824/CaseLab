import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		name: "convex",
		environment: "edge-runtime",
		setupFiles: ["../tests/support/setup.convex.ts"],
		server: { deps: { inline: ["convex-test"] } },
	},
});
