import os
from dotenv import load_dotenv
# from supabase import create_client, Client
import pandas as pd
# import psycopg
from sqlalchemy import create_engine
from dateutil.relativedelta import relativedelta

load_dotenv()

SUPABASE_URI = os.getenv("SUPABASE_URI")

# SQL engine
engine = create_engine(SUPABASE_URI)

# Load tables into dataframes
# goals_df = pd.read_sql("SELECT * FROM goals", engine)
# steps_df = pd.read_sql("SELECT * FROM steps", engine)

# Precondition: window in ["1M", "3M", "6M", "1Y", "3Y", "5Y", "ALL"]
# Returns: Data frame by date with columns goal and quantprogress, consumable by a graph
def pull_graph_data(window: str):

    # DataFrame containing steps associated with quantprogress goals 
    df = pd.read_sql("SELECT date, goal, quantprogress FROM steps WHERE quantprogress IS NOT NULL")

    # Filter by window
    df = _filter_by_window(df, window)

    # Clean types just in case
    df["date"] = pd.to_datetime(df["date"])
    df["quantprogress"] = pd.to_numeric(df["quantprogress"])

    return df


# Precondiiton: df must be indexed by date
def _filter_by_window(df, window):
    end_date = df.index.max()

    windows = {
        "1M": relativedelta(months = 1),
        "3M": relativedelta(months = 3),
        "6M": relativedelta(months = 6),
        "1Y": relativedelta(years = 1),
        "3Y": relativedelta(years = 3),
        "5Y": relativedelta(years = 5),
        "ALL": None
    }

    if window == "ALL":
        return df
    else:
        start_date = end_date - windows[window]

    return df[df.index >= start_date]

# No binaries for now
# def pull_binary_data():
#     #TODO 
#     pass

# Returns: Data frame by date with columns per goal containing accomplishment, nextsteps per goal
def pull_milestone_data(days: int):

    x = days

    # Dataframe containing steps associated with milestone goals, only the past 30 days
    df = pd.read_sql("SELECT date, goal, accomplishment, nextsteps FROM steps " \
                        "WHERE quantprogress IS NULL " \
                        "WHERE date IN ( SELECT DISTINCT date FROM entries ORDER BY date DESC LIMIT {x} )")

    # Create a new column with a dict containing a dict with accomplishment and nextsteps per entry
    df["notes"] = df.apply(lambda r: {"accomplishment": r["accomplishment"], "nextsteps": r["nextsteps"]}, axis=1)

    # Rearrange so each column is a different goal
    df_by_goal = df.pivot(index="date", columns="goal", values="notes").sort_index()

    return df_by_goal


def pull_marginalia():
    # ai summary
    # call pull_graph_data and pull_milestone_data
    return "Placeholder Marginalia"


if __name__ == '__main__':
    pass
