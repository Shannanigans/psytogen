import addAdapter from "./samples/add-adapter.txt?raw";
import aroundGateway from "./samples/around-gateway.txt?raw";
import backupList from "./samples/backup-list.txt?raw";
import backupRestore from "./samples/backup-restore.txt?raw";
import branchCheck from "./samples/branch-check.txt?raw";
import branchFiles from "./samples/branch-files.txt?raw";
import branchSentBack from "./samples/branch-sent-back.txt?raw";
import change from "./samples/change.txt?raw";
import changeDiff from "./samples/change-diff.txt?raw";
import checkFails from "./samples/check-fails.txt?raw";
import confirmMail from "./samples/confirm-mail.txt?raw";
import drift from "./samples/drift.txt?raw";
import exported from "./samples/exported.txt?raw";
import health from "./samples/health.txt?raw";
import inThePause from "./samples/in-the-pause.txt?raw";
import mapAround from "./samples/map-around.txt?raw";
import migrateDry from "./samples/migrate-dry.txt?raw";
import oneCommit from "./samples/one-commit.txt?raw";
import planStops from "./samples/plan-stops.txt?raw";
import planUnsaid from "./samples/plan-unsaid.txt?raw";
import preDeploy from "./samples/pre-deploy.txt?raw";
import retention from "./samples/retention.txt?raw";
import siteMap from "./samples/site-map.txt?raw";
import startChange from "./samples/start-change.txt?raw";
import startCheck from "./samples/start-check.txt?raw";
import startGrow from "./samples/start-grow.txt?raw";
import startNew from "./samples/start-new.txt?raw";
import traceStep from "./samples/trace-step.txt?raw";
import twoModules from "./samples/two-modules.txt?raw";
import vanAdapter from "./samples/van-adapter.txt?raw";

export const SAMPLES = {
	addAdapter,
	aroundGateway,
	backupList,
	backupRestore,
	branchCheck,
	branchFiles,
	branchSentBack,
	change,
	changeDiff,
	checkFails,
	confirmMail,
	drift,
	exported,
	health,
	inThePause,
	mapAround,
	migrateDry,
	oneCommit,
	planStops,
	planUnsaid,
	preDeploy,
	retention,
	siteMap,
	startChange,
	startCheck,
	startGrow,
	startNew,
	traceStep,
	twoModules,
	vanAdapter,
} as const;
