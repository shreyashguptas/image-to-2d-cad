"use client";

import { clsx } from "clsx";
import React from "react";

type BaseStep<K extends string> = { key: K; label: string };

type StepperProps<K extends string> = {
	steps: BaseStep<K>[];
	current: K;
	onChange: (key: K) => void;
};

export function Stepper<K extends string>({ steps, current, onChange }: StepperProps<K>) {
	return (
		<div className="flex items-center gap-2 w-full">
			{steps.map((s, idx) => {
				const isActive = s.key === current;
				const isDone = steps.findIndex((x) => x.key === current) > idx;
				return (
					<React.Fragment key={s.key}>
						<button
							className={clsx(
								"flex items-center gap-2 rounded-full px-3 py-1 text-sm border",
								isActive && "bg-foreground text-background",
								!isActive && "hover:bg-black/5 dark:hover:bg-white/10",
								isDone && "opacity-70"
							)}
							onClick={() => onChange(s.key)}
						>
							<span
								className={clsx(
									"inline-flex items-center justify-center w-5 h-5 rounded-full border",
									isActive ? "bg-background text-foreground" : ""
								)}
							>
								{idx + 1}
							</span>
							{s.label}
						</button>
						{idx < steps.length - 1 ? (
							<div className="flex-1 h-px bg-black/15 dark:bg-white/20" />
						) : null}
					</React.Fragment>
				);
			})}
		</div>
	);
}


