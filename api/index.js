import { createApp } from "../server/app.js";
import { openStore } from "../server/store.js";
import { attachDatabasePool } from "@vercel/functions";

// One pool per warm function instance; schema changes belong to the deploy job.
const db = openStore();
attachDatabasePool(db.pool);
export default createApp(db);
