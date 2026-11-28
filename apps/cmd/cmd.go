package cmd

import (
	"fmt"
	"github.com/spf13/cobra"
	"hy2xs-admin/model/constant"
	"hy2xs-admin/util"
	"os"
)

var rootCmd = &cobra.Command{
	Use:   "hy2xs-admin",
	Short: "HY2XS admin panel for Hysteria2",
	Long:  "HY2XS admin panel for Hysteria2.",
	Run:   run,
}

var (
	version bool
	port    string
)

func init() {
	rootCmd.Flags().BoolVarP(&version, "version", "v", false, "Show version")
	rootCmd.Flags().StringVarP(&port, "port", "p", "", "The port of the web server")
}

func run(cmd *cobra.Command, args []string) {
	if version {
		fmt.Println("HY2XS admin version", constant.Version)
		return
	}

	if err := util.VerifyPort(port); err != nil {
		fmt.Println(err.Error())
		os.Exit(1)
	}
	// Цикла `for { runServer() }` здесь больше нет.
	//
	// Он существовал ради единственного сценария: смена RESET_TRAFFIC_CRON
	// делала StopServer(), runServer возвращался, и цикл поднимал сервис
	// заново, чтобы новое расписание попало в новый планировщик. Это был
	// внутрипроцессный «перезапуск», из-за которого планировщики накапливались
	// (см. service/cron_scheduler.go). Расписание теперь переносится на месте,
	// перезапускать сервер незачем, а перезапуском упавшего юнита занимается
	// systemd (Restart=on-failure) — он для этого и предназначен.
	if err := runServer(port); err != nil {
		fmt.Println(err.Error())
		os.Exit(1)
	}
}

func Execute() {
	if err := rootCmd.Execute(); err != nil {
		os.Exit(1)
	}
}
