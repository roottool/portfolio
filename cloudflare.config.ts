import { defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "portfolio",
		compatibilityDate: "2026-12-29",
		assets: { notFoundHandling: "404-page" },
		// Explicit because the default turns false once a custom domain is added.
		workersDev: true,
		previewUrls: true,
	},
});
