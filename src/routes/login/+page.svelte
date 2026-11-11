<script lang="ts">
	import { page } from '$app/state';
	import { goto, invalidateAll } from '$app/navigation';
	import { COUNTRIES } from '$lib/constants/countries';
	import AddressForm from '$lib/components/AddressForm.svelte';

	let { data } = $props();
	const branding = $derived(data.storefront.branding);
	const rawRedirect = $derived(page.url.searchParams.get('redirect') || '/account');
	const redirectTarget = $derived(
		rawRedirect.startsWith('/') && !rawRedirect.startsWith('//') && !rawRedirect.includes('\\')
			? rawRedirect
			: '/account'
	);
	const isCheckoutRedirect = $derived(redirectTarget.startsWith('/checkout'));

	let activeTab = $state<'login' | 'register' | 'verify' | 'forgot' | 'reset'>('login');

	// Login state
	let loginEmail = $state('');
	let loginPassword = $state('');

	// Register state
	let regName = $state('');
	let regEmail = $state('');
	let regPassword = $state('');
	let regPhone = $state('');
	let regLine1 = $state('');
	let regLine2 = $state('');
	let regCity = $state('');
	let regCounty = $state('');
	let regPostcode = $state('');
	let regCountryCode = $state('GB');
	let websiteHoneypot = $state('');

	// Verification state
	let verifyEmail = $state('');
	let verifyCode = $state('');

	// Forgot / Reset password state
	let forgotEmail = $state('');
	let resetEmail = $state('');
	let resetCode = $state('');
	let resetNewPassword = $state('');
	let resetConfirmPassword = $state('');

	let devCodeHint = $state<string | null>(null);

	let loading = $state(false);
	let errorMsg = $state('');
	let infoMsg = $state('');

	$effect(() => {
		if (data.customer) {
			if (!data.customer.emailVerified) {
				activeTab = 'verify';
				verifyEmail = data.customer.email;
			}
		}
	});

	async function handleLogin(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';
		infoMsg = '';
		loading = true;
		try {
			const res = await fetch('/api/auth/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: loginEmail,
					password: loginPassword
				})
			});
			const result = await res.json();
			if (!res.ok) {
				if (result.error === 'LegacyAccountUnclaimed') {
					forgotEmail = loginEmail;
					activeTab = 'forgot';
					infoMsg =
						'Welcome back! Your historical account and orders have been migrated. Please enter your email below to receive a password reset code and activate your account.';
				} else {
					errorMsg = result.message || 'Sign in failed.';
				}
			} else {
				await invalidateAll();
				if (result.devVerificationCode) {
					devCodeHint = result.devVerificationCode;
				}
				if (!result.customer.emailVerified) {
					verifyEmail = result.customer.email;
					activeTab = 'verify';
					infoMsg = 'Please enter the 6-digit verification code sent to your email address.';
				} else {
					await goto(redirectTarget);
				}
			}
		} catch {
			errorMsg = 'Network error while signing in.';
		} finally {
			loading = false;
		}
	}

	async function handleRegister(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';
		infoMsg = '';
		loading = true;
		try {
			const countryObj = COUNTRIES.find((c) => c.code === regCountryCode) || COUNTRIES[0];
			const res = await fetch('/api/auth/register', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: regName,
					email: regEmail,
					password: regPassword,
					phone: regPhone,
					website: websiteHoneypot,
					address: regLine1.trim()
						? {
								line1: regLine1,
								line2: regLine2,
								city: regCity,
								county: regCounty,
								postcode: regPostcode,
								countryCode: countryObj.code,
								countryName: countryObj.name
						  }
						: undefined
				})
			});
			const result = await res.json();
			if (!res.ok) {
				errorMsg = result.message || 'Could not create account.';
			} else {
				await invalidateAll();
				verifyEmail = result.customer.email;
				if (result.devVerificationCode) {
					devCodeHint = result.devVerificationCode;
				}
				activeTab = 'verify';
				infoMsg = `We have sent a 6-digit verification code to ${verifyEmail}. Enter it below to activate your account.`;
			}
		} catch {
			errorMsg = 'Network error while creating your account.';
		} finally {
			loading = false;
		}
	}

	async function handleVerifyCode(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';
		infoMsg = '';
		loading = true;
		try {
			const res = await fetch('/api/auth/verify-email', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: verifyEmail,
					code: verifyCode
				})
			});
			const result = await res.json();
			if (!res.ok) {
				errorMsg = result.message || 'Verification failed.';
			} else {
				await invalidateAll();
				await goto(redirectTarget);
			}
		} catch {
			errorMsg = 'Network error while verifying code.';
		} finally {
			loading = false;
		}
	}

	async function handleResendCode() {
		errorMsg = '';
		infoMsg = '';
		loading = true;
		try {
			const res = await fetch('/api/auth/resend-code', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: verifyEmail })
			});
			const result = await res.json();
			if (!res.ok) {
				errorMsg = result.message || 'Could not resend verification code.';
			} else {
				if (result.devVerificationCode) {
					devCodeHint = result.devVerificationCode;
				}
				infoMsg = result.message || 'A new 6-digit code has been sent to your email.';
			}
		} catch {
			errorMsg = 'Network error while requesting a new code.';
		} finally {
			loading = false;
		}
	}

	async function handleForgotPassword(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';
		infoMsg = '';
		loading = true;
		try {
			const res = await fetch('/api/auth/forgot-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: forgotEmail })
			});
			const result = await res.json();
			if (!res.ok) {
				errorMsg = result.message || 'Could not send reset code.';
			} else {
				resetEmail = forgotEmail;
				if (result.devVerificationCode) {
					devCodeHint = result.devVerificationCode;
				}
				activeTab = 'reset';
				infoMsg = result.message || `A 6-digit reset code has been sent to ${forgotEmail}.`;
			}
		} catch {
			errorMsg = 'Network error while requesting password reset.';
		} finally {
			loading = false;
		}
	}

	async function handleResetPassword(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';
		infoMsg = '';
		if (resetNewPassword !== resetConfirmPassword) {
			errorMsg = 'Passwords do not match.';
			return;
		}
		if (resetNewPassword.length < 8) {
			errorMsg = 'Password must be at least 8 characters long.';
			return;
		}
		loading = true;
		try {
			const res = await fetch('/api/auth/reset-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: resetEmail,
					code: resetCode,
					newPassword: resetNewPassword
				})
			});
			const result = await res.json();
			if (!res.ok) {
				errorMsg = result.message || 'Password reset failed.';
			} else {
				await invalidateAll();
				await goto(redirectTarget);
			}
		} catch {
			errorMsg = 'Network error while resetting password.';
		} finally {
			loading = false;
		}
	}
</script>

<svelte:head>
	<title>Collector Account — {branding.storeName}</title>
</svelte:head>

<div class="mx-auto max-w-xl">
	<div class="overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-sm">
		<!-- Header -->
		<div class="border-b border-stone-200 bg-store-header-text px-6 py-5 text-white">
			<h1 class="text-lg font-bold tracking-tight">
				{#if activeTab === 'verify'}
					Verify Your Email Address
				{:else if activeTab === 'register'}
					{isCheckoutRedirect ? 'Create Account to Complete Checkout' : 'Create a Collector Account'}
				{:else if activeTab === 'forgot'}
					Reset Your Password
				{:else if activeTab === 'reset'}
					Set New Password
				{:else}
					{isCheckoutRedirect ? 'Sign In to Complete Checkout' : `Sign In to ${branding.storeName}`}
				{/if}
			</h1>
			<p class="mt-1 text-xs text-white/80">
				{#if activeTab === 'verify'}
					{isCheckoutRedirect
						? 'Enter the 6-digit security code sent to your email to verify your account and proceed to checkout.'
						: 'Enter the 6-digit security code sent to your email to unlock ordering and enquiries.'}
				{:else if activeTab === 'forgot'}
					Enter your registered email address and we'll send you a 6-digit code to reset your password.
				{:else if activeTab === 'reset'}
					Enter the 6-digit reset code sent to your email along with your new password.
				{:else if activeTab === 'register'}
					{isCheckoutRedirect
						? 'Register a verified collector account to place your order and secure your reserved items.'
						: 'Register a verified collector account to place orders, submit enquiries, and manage your delivery details.'}
				{:else}
					{isCheckoutRedirect
						? 'Sign in to your verified collector account to complete checkout and place your order.'
						: 'Sign in to your verified collector account to place orders, submit purchase holds, and view your order history.'}
				{/if}
			</p>
		</div>

		{#if isCheckoutRedirect}
			<div class="border-b border-amber-200 bg-amber-50 px-6 py-3 text-xs font-medium text-amber-900 flex items-center gap-2">
				<svg class="h-4 w-4 shrink-0 text-amber-600" viewBox="0 0 20 20" fill="currentColor">
					<path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clip-rule="evenodd" />
				</svg>
				<span>Collector sign-in is required to check out and reserve numismatic items.</span>
			</div>
		{/if}

		{#if activeTab === 'login' || activeTab === 'register'}
			<div class="grid grid-cols-2 border-b border-stone-200 bg-stone-50 text-xs font-bold">
				<button
					type="button"
					onclick={() => {
						activeTab = 'login';
						errorMsg = '';
						infoMsg = '';
					}}
					class="py-3 text-center transition cursor-pointer {activeTab === 'login'
						? 'border-b-2 border-store-accent bg-white text-store-header-text'
						: 'text-stone-500 hover:text-stone-800'}"
				>
					Existing Collector Sign In
				</button>
				<button
					type="button"
					onclick={() => {
						activeTab = 'register';
						errorMsg = '';
						infoMsg = '';
					}}
					class="py-3 text-center transition cursor-pointer {activeTab === 'register'
						? 'border-b-2 border-store-accent bg-white text-store-header-text'
						: 'text-stone-500 hover:text-stone-800'}"
				>
					New Collector Registration
				</button>
			</div>
		{/if}

		<div class="p-6 sm:p-8">
			{#if errorMsg}
				<div class="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
					{errorMsg}
				</div>
			{/if}

			{#if infoMsg}
				<div class="mb-4 rounded-xl border border-store-chip-border bg-store-chip-bg px-4 py-3 text-xs font-medium text-store-header-text">
					{infoMsg}
				</div>
			{/if}

			{#if activeTab === 'login'}
				<form onsubmit={handleLogin} class="space-y-4">
					<div>
						<label for="login-email" class="block text-xs font-semibold text-stone-700">
							Email Address
						</label>
						<input
							id="login-email"
							type="email"
							required
							autocomplete="email"
							bind:value={loginEmail}
							placeholder="collector@example.com"
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2.5 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						/>
					</div>

					<div>
						<label for="login-password" class="block text-xs font-semibold text-stone-700">
							Password
						</label>
						<input
							id="login-password"
							type="password"
							required
							autocomplete="current-password"
							bind:value={loginPassword}
							placeholder="••••••••"
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2.5 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						/>
					</div>

					<button
						type="submit"
						disabled={loading}
						class="w-full rounded-lg bg-store-accent px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-store-accent-dark disabled:opacity-50 cursor-pointer"
					>
						{loading ? 'Signing In...' : 'Sign In'}
					</button>

					<div class="flex justify-end pt-1">
						<button
							type="button"
							onclick={() => {
								forgotEmail = loginEmail;
								activeTab = 'forgot';
								errorMsg = '';
								infoMsg = '';
							}}
							class="text-xs font-medium text-store-accent hover:text-store-accent-dark hover:underline cursor-pointer"
						>
							Forgot password?
						</button>
					</div>
				</form>
			{:else if activeTab === 'register'}
				<form onsubmit={handleRegister} class="space-y-4">
					<!-- Honeypot -->
					<div class="hidden" aria-hidden="true">
						<input type="text" tabindex="-1" autocomplete="off" bind:value={websiteHoneypot} />
					</div>

					<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<div>
							<label for="reg-name" class="block text-xs font-semibold text-stone-700">
								Full Name *
							</label>
							<input
								id="reg-name"
								type="text"
								required
								autocomplete="name"
								bind:value={regName}
								placeholder="e.g. Arthur Pendelton"
								class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
							/>
						</div>
						<div>
							<label for="reg-phone" class="block text-xs font-semibold text-stone-700">
								Telephone (Optional)
							</label>
							<input
								id="reg-phone"
								type="tel"
								autocomplete="tel"
								bind:value={regPhone}
								placeholder="Optional contact number"
								class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
							/>
						</div>
					</div>

					<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<div>
							<label for="reg-email" class="block text-xs font-semibold text-stone-700">
								Email Address *
							</label>
							<input
								id="reg-email"
								type="email"
								required
								autocomplete="email"
								bind:value={regEmail}
								placeholder="your.email@example.com"
								class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
							/>
						</div>
						<div>
							<label for="reg-password" class="block text-xs font-semibold text-stone-700">
								Password (min 8 chars) *
							</label>
							<input
								id="reg-password"
								type="password"
								required
								minlength="8"
								autocomplete="new-password"
								bind:value={regPassword}
								placeholder="At least 8 characters"
								class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
							/>
						</div>
					</div>

					<div class="border-t border-stone-200 pt-4">
						<div class="text-xs font-bold tracking-wide text-stone-700 uppercase">
							Default Delivery Address (Saved for Fast Checkout)
						</div>
						<p class="mt-0.5 text-[11px] text-stone-500">
							Enter your postal address once and it will be pre-selected for all future orders.
						</p>

						<div class="mt-3">
							<AddressForm
								showRecipient={false}
								bind:line1={regLine1}
								bind:line2={regLine2}
								bind:city={regCity}
								bind:county={regCounty}
								bind:postcode={regPostcode}
								bind:countryCode={regCountryCode}
								idPrefix="reg"
								required={true}
							/>
						</div>
					</div>

					<button
						type="submit"
						disabled={loading}
						class="w-full rounded-lg bg-store-accent px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-store-accent-dark disabled:opacity-50 cursor-pointer"
					>
						{loading ? 'Creating Account...' : 'Create Account & Send Verification Code'}
					</button>
				</form>
			{:else if activeTab === 'forgot'}
				<form onsubmit={handleForgotPassword} class="space-y-4">
					<div>
						<label for="forgot-email" class="block text-xs font-semibold text-stone-700">
							Registered Email Address
						</label>
						<input
							id="forgot-email"
							type="email"
							required
							autocomplete="email"
							bind:value={forgotEmail}
							placeholder="collector@example.com"
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2.5 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						/>
					</div>

					<button
						type="submit"
						disabled={loading}
						class="w-full rounded-lg bg-store-accent px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-store-accent-dark disabled:opacity-50 cursor-pointer"
					>
						{loading ? 'Sending Code...' : 'Send Password Reset Code'}
					</button>

					<div class="pt-2 text-center">
						<button
							type="button"
							onclick={() => {
								activeTab = 'login';
								errorMsg = '';
								infoMsg = '';
							}}
							class="text-xs font-medium text-stone-600 hover:text-stone-900 underline cursor-pointer"
						>
							← Back to Sign In
						</button>
					</div>
				</form>
			{:else if activeTab === 'reset'}
				<form onsubmit={handleResetPassword} class="space-y-4">
					{#if devCodeHint}
						<div class="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
							<span class="font-bold">Local Dev Email Preview:</span> Your 6-digit reset code is
							<code class="ml-1 rounded bg-amber-200/80 px-2 py-0.5 font-mono text-sm font-bold">{devCodeHint}</code>
						</div>
					{/if}

					<div>
						<label for="reset-email" class="block text-xs font-semibold text-stone-700">
							Email Address
						</label>
						<input
							id="reset-email"
							type="email"
							required
							autocomplete="email"
							bind:value={resetEmail}
							placeholder="collector@example.com"
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2.5 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						/>
					</div>

					<div>
						<label for="reset-code" class="block text-xs font-semibold text-stone-700">
							6-Digit Reset Code
						</label>
						<input
							id="reset-code"
							type="text"
							inputmode="numeric"
							maxlength="6"
							required
							bind:value={resetCode}
							placeholder="123456"
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2.5 font-mono text-lg tracking-widest text-center focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						/>
					</div>

					<div>
						<label for="reset-new-password" class="block text-xs font-semibold text-stone-700">
							New Password (min. 8 characters)
						</label>
						<input
							id="reset-new-password"
							type="password"
							required
							minlength="8"
							autocomplete="new-password"
							bind:value={resetNewPassword}
							placeholder="••••••••"
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2.5 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						/>
					</div>

					<div>
						<label for="reset-confirm-password" class="block text-xs font-semibold text-stone-700">
							Confirm New Password
						</label>
						<input
							id="reset-confirm-password"
							type="password"
							required
							minlength="8"
							autocomplete="new-password"
							bind:value={resetConfirmPassword}
							placeholder="••••••••"
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2.5 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						/>
					</div>

					<button
						type="submit"
						disabled={loading}
						class="w-full rounded-lg bg-store-accent px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-store-accent-dark disabled:opacity-50 cursor-pointer"
					>
						{loading ? 'Resetting Password...' : 'Reset Password & Sign In'}
					</button>

					<div class="flex items-center justify-between pt-2 text-xs">
						<button
							type="button"
							onclick={async () => {
								errorMsg = '';
								infoMsg = '';
								loading = true;
								try {
									const res = await fetch('/api/auth/forgot-password', {
										method: 'POST',
										headers: { 'Content-Type': 'application/json' },
										body: JSON.stringify({ email: resetEmail })
									});
									const r = await res.json();
									if (r.devVerificationCode) devCodeHint = r.devVerificationCode;
									infoMsg = 'A new 6-digit reset code has been sent.';
								} catch {
									errorMsg = 'Could not resend reset code.';
								} finally {
									loading = false;
								}
							}}
							disabled={loading}
							class="font-semibold text-store-accent underline hover:text-store-header-text cursor-pointer"
						>
							Resend reset code
						</button>
						<button
							type="button"
							onclick={() => {
								activeTab = 'login';
								errorMsg = '';
								infoMsg = '';
							}}
							class="text-stone-500 hover:text-stone-800 cursor-pointer"
						>
							Back to Sign In
						</button>
					</div>
				</form>
			{:else}
				<!-- 6-Digit Email Verification Step -->
				<form onsubmit={handleVerifyCode} class="space-y-4">
					{#if devCodeHint}
						<div class="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
							<span class="font-bold">Local Dev Email Preview:</span> Your 6-digit verification code is
							<code class="ml-1 rounded bg-amber-200/80 px-2 py-0.5 font-mono text-sm font-bold">{devCodeHint}</code>
						</div>
					{/if}

					<div>
						<label for="verify-email" class="block text-xs font-semibold text-stone-700">
							Email Address
						</label>
						<input
							id="verify-email"
							type="email"
							required
							bind:value={verifyEmail}
							class="mt-1 w-full rounded-lg border border-stone-300 bg-stone-50 px-3.5 py-2 text-sm text-stone-700"
						/>
					</div>

					<div>
						<label for="verify-code" class="block text-xs font-semibold text-stone-700">
							6-Digit Verification Code
						</label>
						<input
							id="verify-code"
							type="text"
							inputmode="numeric"
							maxlength="6"
							required
							bind:value={verifyCode}
							placeholder="123456"
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2.5 font-mono text-lg tracking-widest text-center focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						/>
					</div>

					<button
						type="submit"
						disabled={loading}
						class="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
					>
						{loading ? 'Verifying...' : 'Verify Email & Continue'}
					</button>

					<div class="flex items-center justify-between pt-2 text-xs">
						<button
							type="button"
							onclick={handleResendCode}
							disabled={loading}
							class="font-semibold text-store-accent underline hover:text-store-header-text cursor-pointer"
						>
							Resend 6-digit code
						</button>
						<button
							type="button"
							onclick={() => (activeTab = 'login')}
							class="text-stone-500 hover:text-stone-800 cursor-pointer"
						>
							Back to Sign In
						</button>
					</div>
				</form>
			{/if}
		</div>
	</div>
</div>
