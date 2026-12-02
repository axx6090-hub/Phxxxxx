// Web Push (VAPID) is not set up for the store; this stands in for the web-push package
// on Cloudflare, so the build has no Node-only dependency. A push attempt simply fails.
export const setVapidDetails = () => {};
export const sendNotification = async () => {
  throw Object.assign(new Error("Web Push is not available on this server yet"), { statusCode: 501 });
};
export default { setVapidDetails, sendNotification };
