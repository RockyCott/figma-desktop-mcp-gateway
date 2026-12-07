import { configuration } from "./config.js";
import { Gateway } from "./gateway.js";

const gateway = await new Gateway(await configuration())
  .listen()
  .catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") process.exit(0);
    console.error(error.message);
    process.exit(1);
  });
for (const event of ["SIGINT", "SIGTERM"] as const)
  process.once(event, () => {
    void gateway.close();
  });
