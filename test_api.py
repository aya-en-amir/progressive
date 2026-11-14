import os
from dotenv import load_dotenv
from supabase import create_client, Client

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_PUBLISHABLE_KEY = os.getenv("SUPABSUPABASE_PUBLISHABLE_KEYASE_URL")
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SECRET_KEY")
SUPABASE_JWKS_URL = os.getenv("SUPABASE_JWKS_URL")

# Supabase client
supabase = create_client(supabase_url=SUPABASE_URL, supabase_key=SUPABASE_SECRET_KEY)

### Test connection
# try:
#     test = supabase.table('test').select('id').limit(1).execute()
#     print("Sample Data: ", test.data)
# except Exception as e:
#     print("Failed: ", e)

### Add sample data
# try:
#     data = {
#         "title": "im crine"
#     }
#     response = supabase.table('test').insert(data).execute()
#     print("Success, added: ", response.data)
# except Exception as e:
#     print("Failed: ", e)