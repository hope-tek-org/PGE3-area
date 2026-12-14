import createClient, { type Middleware } from "openapi-fetch";
import { notifications } from "@mantine/notifications";
import type { components, paths } from "./schema";
import { API_URL } from "../config";

export type Schemas = components["schemas"];

const TOKEN_KEY = "area.access_token";

export const tokenStore = {
    get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
    set: (t: string) => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* */ } },
    clear: () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* */ } },
};

const auth: Middleware = {
    onRequest({ request }) {
        const token = tokenStore.get();

        if (token)
            request.headers.set("Authorization", `Bearer ${token}`);
        return request;
    },
};

const errorHandler: Middleware = {
    async onResponse({ response }) {
        if (response.ok)
            return response;

        if (response.status === 401) {
            tokenStore.clear();
            if (location.pathname !== "/login")
                location.assign("login");
            return response;
        }

        let message = response.statusText || "Unknow error";
        try {
            const body = await response.clone().json();
            if (body?.message)
                message = Array.isArray(body.message) ? body.message.join(", ") : body.message;
        } catch {
            /* Réponse non Json */
        }
        notifications.show({
            color: "red",
            title: `Error ${response.status}`,
            message
        });
        return response;
    },
    onError() {
        notifications.show({
            color: "red",
            title: `Network`,
            message: "Unable to join the server"
        });
    }
}

export const api = createClient<paths>({ baseUrl: API_URL });
api.use(auth, errorHandler);
