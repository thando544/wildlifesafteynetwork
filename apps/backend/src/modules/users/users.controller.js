import dotenv from "dotenv";
import { z } from "zod";
import { config as envConfig } from "./env.js";
import { pool } from "./db.js";

dotenv.config();

const errors = [];

