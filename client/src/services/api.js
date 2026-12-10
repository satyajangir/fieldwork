export async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...options.headers,
    },
  });
  const body = await response
    .json()
    .catch(() => ({ error: 'The service is unavailable. Please try again.' }));
  if (!response.ok) {
    const error = new Error(body.error || 'Request failed. Please try again.');
    error.status = response.status;
    throw error;
  }
  return body;
}
