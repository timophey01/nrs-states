export const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:8080';
export const API_URL = process.env.API_URL ?? `http://127.0.0.1:${process.env.API_PORT ?? '3000'}`;
export const BEHIND_NGINX = (process.env.WEB_SERVER ?? 'nginx') === 'nginx';
