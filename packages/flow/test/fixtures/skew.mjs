const skew = Number(process.env.SKEW_MS ?? 0);
const real = Date.now.bind(Date);
Date.now = () => real() + skew;
console.log(
	`skew: SKEW_MS=${skew} Date.now()=${new Date(Date.now()).toISOString()} new Date()=${new Date().toISOString()}`,
);
