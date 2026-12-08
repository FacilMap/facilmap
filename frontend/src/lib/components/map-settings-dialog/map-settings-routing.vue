<script setup lang="ts">
	import { type CRU, type BRouterProfile, type MapData } from "facilmap-types";
	import ValidatedField from "../ui/validated-form/validated-field.vue";
	import { useI18n } from "../../utils/i18n.js";
	import { markdownInline } from "facilmap-utils";
	import { showConfirm } from "../ui/alert.vue";
	import { validateRequired } from "../../utils/utils.js";
	import Draggable from "vuedraggable";
	import Icon from "../ui/icon.vue";

	const i18n = useI18n();

	const props = defineProps<{
		mapData: MapData<CRU.CREATE>;
	}>();

	function validateBRouterProfileName(name: string) {
		if (props.mapData.brouterProfiles!.filter((brouterProfiles) => brouterProfiles.name == name).length > 1) {
			return i18n.t("map-settings-dialog.unique-custom-function-name-error");
		}
	}

	function createBRouterProfile(): void {
		props.mapData.brouterProfiles!.push({ name: "", code: "" });
	}

	async function deleteBRouterProfile(customFunction: BRouterProfile): Promise<void> {
		if ((customFunction.name.trim() || customFunction.code.trim()) && !await showConfirm({
			title: i18n.t("map-settings-dialog.delete-brouter-profile-title"),
			message: i18n.t("map-settings-dialog.delete-brouter-profile-message", { name: customFunction.name }),
			variant: "danger",
			okLabel: i18n.t("map-settings-dialog.delete-brouter-profile-button")
		})) {
			return;
		}

		const idx = props.mapData.brouterProfiles!.indexOf(customFunction);
		if (idx != -1) {
			props.mapData.brouterProfiles!.splice(idx, 1);
		}
	}
</script>

<template>
	<!-- eslint-disable vue/no-mutating-props -->

	<h4>{{i18n.t("map-settings-dialog.brouter-profiles-heading")}}</h4>

	<p v-html="markdownInline(i18n.t('map-settings-dialog.brouter-profiles-introduction'), true)"></p>

	<div class="table-responsive">
		<table class="table table-hover table-striped">
			<thead>
				<tr>
					<th style="width: 35%; min-width: 150px">{{i18n.t("map-settings-dialog.brouter-profile-name")}}</th>
					<th style="width: 50%; min-width: 150px">{{i18n.t("map-settings-dialog.brouter-profile-profile")}}</th>
					<th>{{i18n.t("map-settings-dialog.brouter-profile-delete")}}</th>
					<th></th>
				</tr>
			</thead>
			<Draggable
				v-model="props.mapData.brouterProfiles"
				tag="tbody"
				handle=".fm-drag-handle"
				:itemKey="(brouterProfile: any) => props.mapData.brouterProfiles!.indexOf(brouterProfile)"
			>
				<template #item="{ element: brouterProfile }">
					<tr>
						<ValidatedField
							tag="td"
							class="position-relative"
							:value="brouterProfile.name"
							:validators="[validateRequired, validateBRouterProfileName]"
						>
							<template #default="slotProps">
								<input
									class="form-control"
									v-model="brouterProfile.name"
									:ref="slotProps.inputRef"
								/>
								<div class="invalid-tooltip">
									{{slotProps.validationError}}
								</div>
							</template>
						</ValidatedField>
						<td>
							<ValidatedField
								:value="brouterProfile.code"
								:validators="[
									validateRequired
								]"
							>
								<template #default="slotProps">
									<textarea
										class="form-control"
										v-model="brouterProfile.code"
										:ref="slotProps.inputRef"
									></textarea>
									<div class="invalid-tooltip">
										{{slotProps.validationError}}
									</div>
								</template>
							</ValidatedField>
						</td>
						<td class="td-buttons">
							<button type="button" class="btn btn-secondary" @click="deleteBRouterProfile(brouterProfile)">{{i18n.t("map-settings-dialog.route-formula-delete")}}</button>
						</td>
						<td class="td-buttons">
							<button type="button" class="btn btn-secondary fm-drag-handle"><Icon icon="resize-vertical" :alt="i18n.t('map-settings-dialog.route-formula-reorder')"></Icon></button>
						</td>
					</tr>
				</template>
			</Draggable>
			<tfoot>
				<tr>
					<td colspan="4">
						<button type="button" class="btn btn-secondary" @click="createBRouterProfile()"><Icon icon="plus" :alt="i18n.t('map-settings-dialog.route-formula-add')"></Icon></button>
					</td>
					<td class="move"></td>
				</tr>
			</tfoot>
		</table>
	</div>
</template>