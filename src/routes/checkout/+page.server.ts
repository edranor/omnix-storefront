import type { PageServerLoad } from './$types';
import { isPayPalConfigured, getPayPalClientId, getPayPalEnvironment } from '$lib/server/paypal';

export const load: PageServerLoad = async () => {
	const paypalAvailable = isPayPalConfigured();
	return {
		paypal: {
			available: paypalAvailable,
			clientId: paypalAvailable ? getPayPalClientId() : null,
			environment: getPayPalEnvironment()
		}
	};
};
