import os
from dotenv import load     _dotenv
import psycopg

load_dotenv()

SUPABASE_URI = os.getenv("SUPABASE_URI")

with psycopg.connect(SUPABASE_URI) as connection:
    with connection.cursor() as cursor:
        cursor.execute("SELECT title FROM test WHERE id = 1")
        records = cursor.fetchall()
        for row in records:
            print(row)