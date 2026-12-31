import {createInviteHandler,chooseServerKey} from './handler.mjs';
Deno.serve(createInviteHandler({
  projectUrl:Deno.env.get('SUPABASE_URL'),
  adminKey:chooseServerKey((name:string)=>Deno.env.get(name)),
}));
