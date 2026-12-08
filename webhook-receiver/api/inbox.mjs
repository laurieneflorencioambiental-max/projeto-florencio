// Legacy bridge retired. The current CRM uses /api/inbox-v2, which validates conversation identity.
export default {async fetch(){
 return Response.json({status:'disabled'},{status:410,headers:{'cache-control':'no-store'}});
}};
