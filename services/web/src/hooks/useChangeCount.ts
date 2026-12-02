"use client";

import { useState } from "react";

// How many times `value` has changed while the component was on the page (#443). Null means "not
// known yet" (still loading): the first known value isn't a change. Key an element on the count to
// replay its arrival each time, and animate it only from the first change, so nothing moves on load.
export function useChangeCount<T>(value: T | null): number {
  const [seen, setSeen] = useState(value);
  const [count, setCount] = useState(0);
  if (value !== seen) {
    setSeen(value);
    if (seen !== null && value !== null) {
      setCount(count + 1);
      return count + 1;
    }
  }
  return count;
}
