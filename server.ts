import express from 'express'; import pg from 'pg'; import {makeApp} from './lib/app.js';
const app:ReturnType<typeof express>=makeApp(new pg.Pool({connectionString:process.env.DATABASE_URL}));
if(!process.env.VERCEL) app.listen(3000,()=>console.log('http://localhost:3000'));
export default app;
