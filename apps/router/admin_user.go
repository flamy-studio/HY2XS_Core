package router

import (
	"github.com/gin-gonic/gin"
	"hy2xs-admin/controller"
)

func initAdminRouter(adminApi *gin.RouterGroup) {
	admin := adminApi.Group("/admin")
	{
		admin.GET("/me", controller.AdminMe)
		admin.POST("/change-password", controller.AdminChangePassword)
		admin.GET("/security", controller.AdminSecurity)
	}
}
