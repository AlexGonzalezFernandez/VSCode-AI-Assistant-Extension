import matplotlib
matplotlib.use("Agg")  # <-- IMPORTANT: disables Tkinter

import json
import matplotlib.pyplot as plt

with open("full_benchmark_results.json", "r") as f:
    data = json.load(f)

models = ["base", "finetuned"]
temps = sorted(data["base"].keys(), key=float)

def plot_metric(metric, title, ylabel):
    plt.figure()
    for model in models:
        values = [data[model][t][metric] for t in temps]
        plt.plot(temps, values, marker="o", label=model.capitalize())

    plt.xlabel("Temperature")
    plt.ylabel(ylabel)
    plt.title(title)
    plt.ylim(0.0, 1.0)
    plt.grid(True, linestyle="--", alpha=0.5)
    plt.legend()
    plt.tight_layout()
    plt.savefig(f"plots/{metric}.png", dpi=300)
    plt.close()

if __name__ == "__main__":
    plot_metric("syntax_rate", "Syntax Validity vs Temperature", "Syntax Validity Rate")
    plot_metric("runtime_rate", "Runtime Executability vs Temperature", "Runtime Success Rate")
    plot_metric("unit_test_pass_rate", "Unit Test Pass Rate vs Temperature", "Unit Test Pass Rate")
    print("Plots created successfully.")