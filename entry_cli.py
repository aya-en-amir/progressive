import os
from dotenv import load_dotenv
from supabase import create_client

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_PUBLISHABLE_KEY = os.getenv("SUPABSUPABASE_PUBLISHABLE_KEYASE_URL")
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SECRET_KEY")
SUPABASE_JWKS_URL = os.getenv("SUPABASE_JWKS_URL")

# Supabase client
supabase = create_client(supabase_url=SUPABASE_URL, supabase_key=SUPABASE_SECRET_KEY)

def entry():
    goal = input("\nGoal: ")

    try:
        response = supabase.table('goals').select('goalname').execute()
        goals = [k['goalname'] for k in response.data]
        print(goals)
        if goal in goals:
            accomplishment = input("\nProgress so far: ")
            next_steps = input("\nNext steps: ")
            quant = input("\nQuantified progress: ")
            data = {
                "goal": goal,
                "accomplishment": accomplishment,
                "nextsteps": next_steps,
            }
            if quant:
                data["quantprogress"] = quant
            response = supabase.table('steps').insert(data).execute()
            print("Success, added: ", response.data)
        else:
            print("Goal not in goals.")
    except Exception as e:
        print("Failed: ", e)

if __name__ == '__main__':
    entry()
