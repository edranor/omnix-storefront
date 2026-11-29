<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { COUNTRIES } from '$lib/constants/countries';

	interface Props {
		recipientName?: string;
		line1?: string;
		line2?: string;
		city?: string;
		county?: string;
		postcode?: string;
		countryCode?: string;
		idPrefix?: string;
		required?: boolean;
		showRecipient?: boolean;
		recipientLabel?: string;
	}

	let {
		recipientName = $bindable(''),
		line1 = $bindable(''),
		line2 = $bindable(''),
		city = $bindable(''),
		county = $bindable(''),
		postcode = $bindable(''),
		countryCode = $bindable('GB'),
		idPrefix = 'addr',
		required = true,
		showRecipient = true,
		recipientLabel = 'Recipient Name'
	}: Props = $props();
</script>

<div class="space-y-3">
	{#if showRecipient}
		<div>
			<label for="{idPrefix}-recipient" class="block text-xs font-medium text-stone-700">
				{recipientLabel} {required ? '*' : ''}
			</label>
			<input
				id="{idPrefix}-recipient"
				type="text"
				{required}
				bind:value={recipientName}
				class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm shadow-2xs focus:border-store-accent focus:outline-hidden"
			/>
		</div>
	{/if}

	<div>
		<label for="{idPrefix}-line1" class="block text-xs font-medium text-stone-700">
			Address Line 1 {required ? '*' : ''}
		</label>
		<input
			id="{idPrefix}-line1"
			type="text"
			{required}
			bind:value={line1}
			placeholder="House number and street"
			class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm shadow-2xs focus:border-store-accent focus:outline-hidden"
		/>
	</div>

	<div>
		<label for="{idPrefix}-line2" class="block text-xs font-medium text-stone-700">
			Address Line 2 (Optional)
		</label>
		<input
			id="{idPrefix}-line2"
			type="text"
			bind:value={line2}
			placeholder="Apartment, suite, unit, etc."
			class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm shadow-2xs focus:border-store-accent focus:outline-hidden"
		/>
	</div>

	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
		<div>
			<label for="{idPrefix}-city" class="block text-xs font-medium text-stone-700">
				Town / City {required ? '*' : ''}
			</label>
			<input
				id="{idPrefix}-city"
				type="text"
				{required}
				bind:value={city}
				class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm shadow-2xs focus:border-store-accent focus:outline-hidden"
			/>
		</div>
		<div>
			<label for="{idPrefix}-county" class="block text-xs font-medium text-stone-700">
				County / State
			</label>
			<input
				id="{idPrefix}-county"
				type="text"
				bind:value={county}
				class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm shadow-2xs focus:border-store-accent focus:outline-hidden"
			/>
		</div>
	</div>

	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
		<div>
			<label for="{idPrefix}-postcode" class="block text-xs font-medium text-stone-700">
				Postcode / ZIP {required ? '*' : ''}
			</label>
			<input
				id="{idPrefix}-postcode"
				type="text"
				{required}
				bind:value={postcode}
				class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm shadow-2xs focus:border-store-accent focus:outline-hidden"
			/>
		</div>
		<div>
			<label for="{idPrefix}-country" class="block text-xs font-medium text-stone-700">
				Country {required ? '*' : ''}
			</label>
			<select
				id="{idPrefix}-country"
				bind:value={countryCode}
				class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm shadow-2xs focus:border-store-accent focus:outline-hidden"
			>
				{#each COUNTRIES as c}
					<option value={c.code}>{c.name}</option>
				{/each}
			</select>
		</div>
	</div>
</div>
