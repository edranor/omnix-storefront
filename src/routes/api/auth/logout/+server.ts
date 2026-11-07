import { json, type RequestHandler } from '@sveltejs/kit';
import {
	revokeCustomerSession,
	SESSION_COOKIE_NAME
} from '$lib/server/auth/customerAuth';

export const POST: RequestHandler = async ({ cookies }) => {
	const token = cookies.get(SESSION_COOKIE_NAME);
	revokeCustomerSession(token);
	cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
	return json({ success: true });
};
