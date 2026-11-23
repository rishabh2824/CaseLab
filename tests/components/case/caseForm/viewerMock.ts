import type { AdminViewer } from "#lib/adminViewer.js";
import { makeViewer } from "../../../support/factories.js";

// The signed-in admin the mocked `#lib/adminViewer.js` reports. It lives in a module of its own because the mock factory imports it while the form is still loading, and a factory that imported the larger support module (which imports the form) would wait on itself.
export const viewerState: { current: AdminViewer["admin"] } = {
	current: makeViewer().admin,
};

// Each test file mocks the viewer with `vi.mock("#lib/adminViewer.js", async () => (await import("./viewerMock.js")).adminViewerModule)`.
export const adminViewerModule = {
	getViewerContext: () => ({
		admin: viewerState.current,
		isSuper: viewerState.current.role === "super",
	}),
};
