import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import AdminHome from "../../src/routes/(app)/admin/+page.svelte";
import NewCase from "../../src/routes/(app)/admin/cases/new/+page.svelte";
import { makeViewer } from "../support/factories.js";

let viewer = makeViewer();

vi.mock("#lib/adminViewer.js", () => ({
	getViewerContext: () => viewer,
}));

const manageAdmins = () => page.getByRole("link", { name: "Manage admins" });

beforeEach(() => {
	viewer = makeViewer("admin");
});

describe("admin home", () => {
	// Tests that the three main entry points are always offered.
	it("links to creating and editing cases and to past sessions", async () => {
		await render(AdminHome);
		await expect
			.element(page.getByRole("link", { name: /Create New Case/ }))
			.toHaveAttribute("href", "/admin/cases/new");
		await expect
			.element(page.getByRole("link", { name: /Edit Existing Case/ }))
			.toHaveAttribute("href", "/admin/cases");
		await expect
			.element(page.getByRole("link", { name: /View Past Sessions/ }))
			.toHaveAttribute("href", "/admin/sessions");
	});

	// Tests that only a super admin is offered the roster page.
	it("shows Manage admins to a super admin only", async () => {
		viewer = makeViewer("super");
		const first = await render(AdminHome);
		await expect
			.element(manageAdmins())
			.toHaveAttribute("href", "/admin/admins");
		first.unmount();

		viewer = makeViewer("admin");
		await render(AdminHome);
		await expect.element(manageAdmins()).not.toBeInTheDocument();
	});
});

describe("new case chooser", () => {
	// Tests that both ways to begin a case are offered.
	it("links to the blank form and the template picker", async () => {
		await render(NewCase);
		await expect
			.element(page.getByRole("link", { name: /Start From Scratch/ }))
			.toHaveAttribute("href", "/admin/cases/new/blank");
		await expect
			.element(
				page.getByRole("link", { name: /Use Existing Case As Template/ }),
			)
			.toHaveAttribute("href", "/admin/cases/new/template");
	});
});
