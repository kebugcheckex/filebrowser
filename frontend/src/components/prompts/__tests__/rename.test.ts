import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, nextTick, reactive } from "vue";
import RenamePrompt from "@/components/prompts/Rename.vue";
import { files as api } from "@/api";

vi.mock("@/api", () => ({
  files: {
    fetch: vi.fn(),
    move: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("@/api/utils", () => ({
  removePrefix: (value: string) => value.replace(/^\/files/, ""),
}));

const prompt = RenamePrompt as any;

function makeContext(name = "report.txt", isDir = false, isListing = true) {
  const target = {
    name,
    isDir,
    url: `/files/parent/${encodeURIComponent(name)}${isDir ? "/" : ""}`,
  };
  const context = reactive<any>({
    ...prompt.data(),
    req: isListing ? { items: [target] } : target,
    selected: [0],
    selectedCount: 1,
    isListing,
    reload: false,
    preselect: "",
    $refs: {
      nameInput: { focus: vi.fn(), setSelectionRange: vi.fn() },
    },
    $nextTick: nextTick,
    $router: { push: vi.fn() },
    $showError: vi.fn(),
    closeHovers: vi.fn(),
  });

  for (const key of ["target", "oldName", "hasConflict", "canSubmit"]) {
    const value = computed(() => prompt.computed[key].call(context));
    Object.defineProperty(context, key, { get: () => value.value });
  }
  prompt.created.call(context);
  return context;
}

describe("rename prompt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["report.txt", false, "report"],
    ["archive.tar.gz", false, "archive.tar"],
    ["README", false, "README"],
    [".gitignore", false, ".gitignore"],
    [".config.json", false, ".config"],
    ["folder.txt", true, "folder.txt"],
  ])("selects the editable name of %s", async (name, isDir, selected) => {
    const context = makeContext(name, isDir);

    await prompt.mounted.call(context);

    expect(context.name).toBe(name);
    expect(context.$refs.nameInput.focus).toHaveBeenCalled();
    expect(context.$refs.nameInput.setSelectionRange).toHaveBeenCalledWith(
      0,
      selected.length
    );
    expect(api.fetch).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "reactively blocks conflicts with a sibling (isDir: %s)",
    async (isDir) => {
      const context = makeContext();
      context.req.items.push({ name: "résumé #1.txt", isDir });

      context.name = "résumé #1.txt";
      expect(context.hasConflict).toBe(true);
      expect(context.canSubmit).toBe(false);
      await prompt.methods.submit.call(context);
      expect(api.move).not.toHaveBeenCalled();
      expect(context.closeHovers).not.toHaveBeenCalled();

      context.name = "available.txt";
      expect(context.hasConflict).toBe(false);
      expect(context.canSubmit).toBe(true);
      await prompt.methods.submit.call(context);
      expect(api.move).toHaveBeenCalledWith([
        { from: "/files/parent/report.txt", to: "/files/parent/available.txt" },
      ]);
      expect(context.preselect).toBe("/parent/available.txt");
      expect(context.reload).toBe(true);
    }
  );

  it("blocks empty and unchanged names without reporting a conflict", async () => {
    const context = makeContext();

    for (const name of ["", "report.txt"]) {
      context.name = name;
      expect(context.hasConflict).toBe(false);
      expect(context.canSubmit).toBe(false);
      await prompt.methods.submit.call(context);
    }
    expect(api.move).not.toHaveBeenCalled();
  });

  it("waits for the parent listing when renaming from a preview or editor", async () => {
    let resolve!: (resource: Resource) => void;
    vi.mocked(api.fetch).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      })
    );
    const context = makeContext("report.txt", false, false);
    const mounted = prompt.mounted.call(context);
    context.name = "existing.txt";

    expect(context.canSubmit).toBe(false);
    await prompt.methods.submit.call(context);
    expect(api.move).not.toHaveBeenCalled();
    expect(api.fetch).toHaveBeenCalledWith("/files/parent/");

    resolve({ items: [{ name: "existing.txt" }] } as Resource);
    await mounted;
    expect(context.loadingSiblings).toBe(false);
    expect(context.hasConflict).toBe(true);
    expect(context.canSubmit).toBe(false);
    await prompt.methods.submit.call(context);
    expect(api.move).not.toHaveBeenCalled();

    context.name = "new #1.txt";
    expect(context.hasConflict).toBe(false);
    expect(context.canSubmit).toBe(true);
    await prompt.methods.submit.call(context);
    expect(context.$router.push).toHaveBeenCalledWith({
      path: "/files/parent/new%20%231.txt",
    });
  });

  it("reports a failed parent listing and allows retrying the rename", async () => {
    const error = new Error("Could not load parent folder");
    vi.mocked(api.fetch).mockRejectedValue(error);
    const context = makeContext("report.txt", false, false);

    await prompt.mounted.call(context);

    expect(context.$showError).toHaveBeenCalledWith(error);
    expect(context.loadingSiblings).toBe(false);
    context.name = "new.txt";
    expect(context.canSubmit).toBe(true);
  });
});
