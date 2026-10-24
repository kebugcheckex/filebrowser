<template>
  <div class="card floating">
    <div class="card-title">
      <h2>{{ $t("prompts.rename") }}</h2>
    </div>

    <div class="card-content">
      <p>
        {{ $t("prompts.renameMessage") }} <code>{{ oldName }}</code
        >:
      </p>
      <input
        id="focus-prompt"
        ref="nameInput"
        class="input input--block"
        :class="{ 'input--red': hasConflict }"
        type="text"
        :aria-invalid="hasConflict"
        :aria-describedby="hasConflict ? 'rename-conflict' : undefined"
        @keyup.enter="submit"
        v-model.trim="name"
      />
      <p
        v-if="hasConflict"
        id="rename-conflict"
        class="rename-conflict"
        role="alert"
      >
        {{ $t("prompts.renameConflict") }}
      </p>
    </div>

    <div class="card-action">
      <button
        class="button button--flat button--grey"
        @click="closeHovers"
        :aria-label="$t('buttons.cancel')"
        :title="$t('buttons.cancel')"
      >
        {{ $t("buttons.cancel") }}
      </button>
      <button
        @click="submit"
        class="button button--flat"
        type="submit"
        :aria-label="$t('buttons.rename')"
        :title="$t('buttons.rename')"
        :disabled="!canSubmit"
      >
        {{ $t("buttons.rename") }}
      </button>
    </div>
  </div>
</template>

<script>
import { mapActions, mapState, mapWritableState } from "pinia";
import { useFileStore } from "@/stores/file";
import { useLayoutStore } from "@/stores/layout";
import url from "@/utils/url";
import { files as api } from "@/api";
import { removePrefix } from "@/api/utils";

export default {
  name: "rename",
  data: function () {
    return {
      name: "",
      siblings: [],
      loadingSiblings: false,
    };
  },
  created() {
    this.name = this.oldName;
    this.loadingSiblings = !this.isListing;
  },
  async mounted() {
    // Wait until the modal has focused the input before setting its selection.
    await this.$nextTick();
    const input = this.$refs.nameInput;
    const extensionStart = this.oldName.lastIndexOf(".");
    const end =
      !this.target.isDir && extensionStart > 0
        ? extensionStart
        : this.oldName.length;
    input.focus();
    input.setSelectionRange(0, end);

    if (!this.isListing) {
      try {
        const parent = await api.fetch(
          url.removeLastDir(this.target.url) + "/"
        );
        this.siblings = parent.items;
      } catch (e) {
        this.$showError(e);
      } finally {
        this.loadingSiblings = false;
      }
    }
  },
  inject: ["$showError"],
  computed: {
    ...mapState(useFileStore, [
      "req",
      "selected",
      "selectedCount",
      "isListing",
    ]),
    ...mapWritableState(useFileStore, ["reload", "preselect"]),
    target() {
      if (!this.isListing) {
        return this.req;
      }

      if (this.selectedCount === 0 || this.selectedCount > 1) {
        // This shouldn't happen.
        return null;
      }

      return this.req.items[this.selected[0]];
    },
    oldName() {
      return this.target?.name ?? "";
    },
    hasConflict() {
      if (this.name === this.oldName) return false;
      const items = this.isListing ? this.req.items : this.siblings;
      return items.some((item) => item.name === this.name);
    },
    canSubmit() {
      return (
        this.name !== "" &&
        this.name !== this.oldName &&
        !this.hasConflict &&
        !this.loadingSiblings
      );
    },
  },
  methods: {
    ...mapActions(useLayoutStore, ["closeHovers"]),
    cancel: function () {
      this.closeHovers();
    },
    submit: async function () {
      if (!this.canSubmit) {
        return;
      }
      const oldLink = this.target.url;
      const newLink =
        url.removeLastDir(oldLink) + "/" + encodeURIComponent(this.name);

      try {
        await api.move([{ from: oldLink, to: newLink }]);
        if (!this.isListing) {
          this.$router.push({ path: newLink });
          return;
        }

        this.preselect = removePrefix(newLink);

        this.reload = true;
      } catch (e) {
        this.$showError(e);
      }

      this.closeHovers();
    },
  },
};
</script>

<style scoped>
.rename-conflict {
  color: var(--red);
}
</style>
