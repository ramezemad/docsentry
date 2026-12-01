import next from "eslint-config-next";

const config = [...next, { ignores: [".next/**", "node_modules/**", "evals/**", "next-env.d.ts"] }];

export default config;
